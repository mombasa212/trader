// src/adaptiveTradingEngine.js
// Core adaptive trading engine that integrates with the RL system

class AdaptiveTradingEngine {
    constructor(config = {}) {
        this.config = config;
        this.bayesian = new BayesianConfidenceEngine();
        this.pendingTrades = {};
        this.signalWeights = {
            'RSI': 1.0,
            'MACD': 1.0,
            'BOLLINGER': 1.0,
            'TREND': 1.0,
            'VOLUME': 1.0
        };
        this.regimeModels = new Map();
    }

    // Main decision function
    async decide(ticks, strategy, symbol) {
        if (!ticks || ticks.length < 50) {
            return null;
        }

        // Detect market regime
        const regime = this.detectRegime(ticks);
        
        // Calculate signals
        const signals = await this.calculateSignals(ticks);
        
        // Get weighted signal based on regime
        const weightedSignal = this.aggregateSignals(signals, regime);
        
        if (!weightedSignal) {
            return null;
        }

        // Get Bayesian confidence
        const probability = this.bayesian.getProbability();
        
        // Final confidence score
        const confidence = this.calculateConfidence(weightedSignal, probability, regime);
        
        if (confidence < 4.0) {
            return null;
        }

        const tradeId = `${symbol}_${Date.now()}`;
        
        return {
            tradeId,
            signal: weightedSignal.direction, // 'CALL' or 'PUT'
            confidence,
            regime,
            symbol,
            entryPrice: ticks[ticks.length - 1].price,
            timestamp: Date.now(),
            signals
        };
    }

    // Learn from trade outcome
    async learn(tradeId, outcome) {
        const trade = this.pendingTrades[tradeId];
        if (!trade) {
            return false;
        }

        // Update Bayesian engine
        this.bayesian.update(
            trade.confidence,
            outcome,
            trade.regime
        );

        delete this.pendingTrades[tradeId];
        return true;
    }

    // Detect market regime from price action
    detectRegime(ticks) {
        const prices = ticks.map(t => t.price || t.quote);
        if (prices.length < 20) return 'UNKNOWN';

        // Calculate returns
        const returns = [];
        for (let i = 1; i < prices.length; i++) {
            returns.push((prices[i] - prices[i-1]) / prices[i-1]);
        }

        // Volatility
        const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((a, b) => a + Math.pow(b - avgReturn, 2), 0) / returns.length;
        const volatility = Math.sqrt(variance);

        // Trend
        const window = Math.floor(prices.length / 4);
        const recentAvg = prices.slice(-window).reduce((a, b) => a + b, 0) / window;
        const olderAvg = prices.slice(0, window).reduce((a, b) => a + b, 0) / window;
        const trend = (recentAvg - olderAvg) / olderAvg;

        // Classify
        if (volatility > 0.001) {
            if (trend > 0.0005) return 'HIGH_VOL_UPTREND';
            if (trend < -0.0005) return 'HIGH_VOL_DOWNTREND';
            return 'HIGH_VOL_RANGE';
        } else {
            if (trend > 0.0002) return 'LOW_VOL_UPTREND';
            if (trend < -0.0002) return 'LOW_VOL_DOWNTREND';
            return 'LOW_VOL_RANGE';
        }
    }

    // Calculate individual signals
    async calculateSignals(ticks) {
        const prices = ticks.map(t => t.price || t.quote);
        
        return {
            RSI: this.calculateRSI(prices),
            MACD: this.calculateMACD(prices),
            BOLLINGER: this.calculateBollinger(prices),
            TREND: this.calculateTrend(prices),
            VOLUME: ticks.length > 0 ? 0.5 : 0 // Simplified
        };
    }

    calculateRSI(prices, period = 14) {
        if (prices.length < period + 1) return { value: 50, signal: 'NEUTRAL', strength: 0 };
        
        let gains = 0, losses = 0;
        for (let i = prices.length - period; i < prices.length; i++) {
            const change = prices[i] - prices[i-1];
            if (change > 0) gains += change;
            else losses -= change;
        }
        
        const rs = gains / (losses || 1);
        const rsi = 100 - (100 / (1 + rs));
        
        let signal = 'NEUTRAL';
        if (rsi < 30) signal = 'CALL';
        else if (rsi > 70) signal = 'PUT';
        
        const strength = rsi < 30 ? (30 - rsi) / 30 : rsi > 70 ? (rsi - 70) / 30 : 0;
        
        return { value: rsi, signal, strength };
    }

    calculateMACD(prices, fast = 12, slow = 26, signalPeriod = 9) {
        if (prices.length < slow + signalPeriod) return { value: 0, signal: 'NEUTRAL', strength: 0 };
        
        // Simplified MACD
        const fastMA = prices.slice(-fast).reduce((a, b) => a + b, 0) / fast;
        const slowMA = prices.slice(-slow).reduce((a, b) => a + b, 0) / slow;
        const macdLine = fastMA - slowMA;
        
        const prevFastMA = prices.slice(-fast - 1, -1).reduce((a, b) => a + b, 0) / fast;
        const prevSlowMA = prices.slice(-slow - 1, -1).reduce((a, b) => a + b, 0) / slow;
        const prevMacdLine = prevFastMA - prevSlowMA;
        
        let signal = 'NEUTRAL';
        if (macdLine > 0 && macdLine > prevMacdLine) signal = 'CALL';
        else if (macdLine < 0 && macdLine < prevMacdLine) signal = 'PUT';
        
        const strength = Math.abs(macdLine) / ((fastMA + slowMA) / 2);
        
        return { value: macdLine, signal, strength: Math.min(1, strength * 100) };
    }

    calculateBollinger(prices, period = 20, stdDev = 2) {
        if (prices.length < period) return { value: 0, signal: 'NEUTRAL', strength: 0 };
        
        const slice = prices.slice(-period);
        const avg = slice.reduce((a, b) => a + b, 0) / period;
        const variance = slice.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / period;
        const std = Math.sqrt(variance);
        
        const currentPrice = prices[prices.length - 1];
        const upperBand = avg + stdDev * std;
        const lowerBand = avg - stdDev * std;
        
        let signal = 'NEUTRAL';
        if (currentPrice < lowerBand) signal = 'CALL';
        else if (currentPrice > upperBand) signal = 'PUT';
        
        const strength = currentPrice < lowerBand ? (lowerBand - currentPrice) / std :
                         currentPrice > upperBand ? (currentPrice - upperBand) / std : 0;
        
        return { 
            value: (currentPrice - avg) / std, 
            signal, 
            strength: Math.min(1, strength),
            upperBand,
            lowerBand
        };
    }

    calculateTrend(prices) {
        if (prices.length < 20) return { value: 0, signal: 'NEUTRAL', strength: 0 };
        
        const shortMA = prices.slice(-10).reduce((a, b) => a + b, 0) / 10;
        const longMA = prices.slice(-30).reduce((a, b) => a + b, 0) / 30;
        
        const trend = (shortMA - longMA) / longMA;
        
        let signal = 'NEUTRAL';
        if (trend > 0.001) signal = 'CALL';
        else if (trend < -0.001) signal = 'PUT';
        
        return { value: trend, signal, strength: Math.min(1, Math.abs(trend) * 1000) };
    }

    // Aggregate signals with weights
    aggregateSignals(signals, regime) {
        let callScore = 0;
        let putScore = 0;
        let totalWeight = 0;

        for (const [signalName, signalData] of Object.entries(signals)) {
            const weight = this.signalWeights[signalName] || 1.0;
            totalWeight += weight;

            if (signalData.signal === 'CALL') {
                callScore += weight * signalData.strength;
            } else if (signalData.signal === 'PUT') {
                putScore += weight * signalData.strength;
            }
        }

        if (callScore === 0 && putScore === 0) {
            return null;
        }

        const normalizedCall = callScore / totalWeight;
        const normalizedPut = putScore / totalWeight;

        return {
            direction: callScore >= putScore ? 'CALL' : 'PUT',
            strength: Math.max(normalizedCall, normalizedPut),
            callScore: normalizedCall,
            putScore: normalizedPut
        };
    }

    // Calculate final confidence score
    calculateConfidence(signal, probability, regime) {
        // Base confidence from signal strength
        const signalConf = signal.strength * 10;
        
        // Bayesian adjustment
        const bayesianConf = probability.winProb * 10;
        
        // Regime bonus (if we have historical data for this regime)
        const regimeBonus = this.getRegimeBonus(regime);
        
        // Weighted average
        const confidence = (signalConf * 0.4 + bayesianConf * 0.4 + regimeBonus * 0.2);
        
        return Math.min(10, Math.max(0, confidence));
    }

    getRegimeBonus(regime) {
        // Default bonuses - would be learned over time
        const bonuses = {
            'HIGH_VOL_UPTREND': 6,
            'HIGH_VOL_DOWNTREND': 6,
            'LOW_VOL_RANGE': 5,
            'LOW_VOL_UPTREND': 7,
            'LOW_VOL_DOWNTREND': 7
        };
        return bonuses[regime] || 5;
    }

    // Update weights from backtest results
    updateWeightsFromBacktest(results) {
        if (results.weightEvolution && results.weightEvolution.length > 0) {
            const latest = results.weightEvolution[results.weightEvolution.length - 1];
            this.signalWeights = latest.weights || this.signalWeights;
        }
    }
}

// Bayesian Confidence Engine
class BayesianConfidenceEngine {
    constructor() {
        // Prior: Beta distribution parameters
        this.alpha = 1; // successes + 1
        this.beta = 1;  // failures + 1
        
        // Track by confidence bin and regime
        this.history = {
            byConfidence: {}, // confidence bin -> {wins, losses}
            byRegime: {}      // regime -> {wins, losses}
        };
    }

    getProbability() {
        const total = this.alpha + this.beta;
        const winProb = this.alpha / total;
        const uncertainty = Math.sqrt(winProb * (1 - winProb) / total);
        
        return {
            winProb,
            lossProb: 1 - winProb,
            uncertainty,
            sampleSize: total - 2
        };
    }

    update(confidence, outcome, regime) {
        // Update global prior
        if (outcome === 1) {
            this.alpha++;
        } else if (outcome === -1) {
            this.beta++;
        }

        // Update by confidence bin
        const confBin = Math.floor(confidence);
        if (!this.history.byConfidence[confBin]) {
            this.history.byConfidence[confBin] = { wins: 0, losses: 0 };
        }
        if (outcome === 1) {
            this.history.byConfidence[confBin].wins++;
        } else if (outcome === -1) {
            this.history.byConfidence[confBin].losses++;
        }

        // Update by regime
        if (!this.history.byRegime[regime]) {
            this.history.byRegime[regime] = { wins: 0, losses: 0 };
        }
        if (outcome === 1) {
            this.history.byRegime[regime].wins++;
        } else if (outcome === -1) {
            this.history.byRegime[regime].losses++;
        }
    }

    getConfidenceCalibration() {
        const calibration = {};
        for (const [bin, data] of Object.entries(this.history.byConfidence)) {
            const total = data.wins + data.losses;
            if (total > 0) {
                calibration[bin] = data.wins / total;
            }
        }
        return calibration;
    }
}

module.exports = { AdaptiveTradingEngine, BayesianConfidenceEngine };
