/**
 * Adaptive Backtest Engine
 * Walk-forward optimization and backtesting harness
 */

const RLWeightOptimizer = require('./rlWeightOptimizer');

class AdaptiveBacktester {
    constructor(dataProvider, initialCapital = 10000) {
        this.data = dataProvider;
        this.initialCapital = initialCapital;
        this.capital = initialCapital;
        this.results = [];
        this.equityCurve = [initialCapital];
    }

    /**
     * Walk-forward optimization: train on window, test on next period
     */
    async walkForwardTest(config) {
        const {
            trainWindow = 500,    // ticks to train on
            testWindow = 100,     // ticks to test on
            step = 50,            // how far to slide window
            totalIterations = 20
        } = config;

        let globalResults = {
            trades: [],
            winRate: 0,
            sharpe: 0,
            maxDrawdown: 0,
            weightEvolution: [],
            iterations: 0
        };

        let startIdx = 0;
        
        for (let iter = 0; iter < totalIterations; iter++) {
            const trainEnd = startIdx + trainWindow;
            const testEnd = trainEnd + testWindow;
            
            if (testEnd > this.data.length) break;

            // Split data
            const trainData = this.data.slice(startIdx, trainEnd);
            const testData = this.data.slice(trainEnd, testEnd);

            // Initialize fresh optimizer for this fold
            const rlOptimizer = new RLWeightOptimizer({ lr: 0.02 });

            // Track training performance
            let trainTrades = [];
            let trainCapital = this.initialCapital;

            // 🎓 TRAINING PHASE: learn weights from historical data
            for (let i = 100; i < trainData.length; i++) {
                const ticks = trainData.slice(i - 100, i);
                const decision = this.makeDecision(ticks, rlOptimizer);
                
                if (decision) {
                    // Simulate outcome using next tick
                    const entry = ticks[ticks.length - 1].price;
                    const exit = trainData[i]?.price || entry;
                    const pnl = decision.signal === 'CALL' ? exit - entry : entry - exit;
                    const risk = 0.01 * trainCapital;
                    
                    trainCapital += pnl;
                    
                    trainTrades.push({ pnl, risk });
                    
                    // RL update
                    const state = rlOptimizer.getState(
                        decision.regime,
                        this.calculateWinRate(trainTrades),
                        decision.confidence,
                        this.calculateVolatility(ticks)
                    );
                    
                    const reward = rlOptimizer.calculateReward(trainTrades);
                    const action = rlOptimizer.chooseAction(state);
                    
                    // Estimate next state
                    const nextState = rlOptimizer.getState(
                        decision.regime,
                        this.calculateWinRate(trainTrades),
                        decision.confidence,
                        this.calculateVolatility(ticks)
                    );
                    
                    rlOptimizer.update(state, action, reward, nextState);
                    rlOptimizer.step();
                }
            }

            // 🧪 TESTING PHASE: evaluate on unseen data
            let testCapital = this.initialCapital;
            let testTrades = [];
            
            for (let i = 100; i < testData.length; i++) {
                const ticks = testData.slice(i - 100, i);
                const decision = this.makeDecision(ticks, rlOptimizer);
                
                if (decision) {
                    const entry = ticks[ticks.length - 1].price;
                    const exit = testData[i]?.price || entry;
                    const pnl = decision.signal === 'CALL' ? exit - entry : entry - exit;
                    const risk = 0.01 * testCapital;
                    
                    testCapital += pnl;
                    
                    testTrades.push({ pnl, risk });
                    
                    globalResults.trades.push({
                        iter,
                        idx: i,
                        signal: decision.signal,
                        confidence: decision.confidence,
                        pnl,
                        capital: testCapital
                    });
                    
                    this.equityCurve.push(testCapital);
                }
            }

            // Record weight evolution for analysis
            globalResults.weightEvolution.push({
                iteration: iter,
                trainCapital,
                testCapital,
                trainTrades: trainTrades.length,
                testTrades: testTrades.length,
                rlStats: rlOptimizer.getStats()
            });

            globalResults.iterations++;
            startIdx += step;
        }

        // Aggregate metrics
        if (globalResults.trades.length > 0) {
            const wins = globalResults.trades.filter(t => t.pnl > 0).length;
            const total = globalResults.trades.length;
            const returns = globalResults.trades.map(t => t.pnl / 100); // normalize
            
            globalResults.winRate = total > 0 ? wins / total : 0;
            globalResults.sharpe = this.calculateSharpe(returns);
            globalResults.maxDrawdown = this.calculateMaxDrawdown(this.equityCurve);
        }
        
        return globalResults;
    }

    /**
     * Simple decision logic for backtesting
     */
    makeDecision(ticks, rlOptimizer) {
        if (ticks.length < 20) return null;
        
        const currentPrice = ticks[ticks.length - 1].price;
        const prevPrice = ticks[ticks.length - 2].price;
        
        // Simple momentum signal
        const momentum = (currentPrice - prevPrice) / prevPrice;
        const regime = Math.abs(momentum) > 0.001 ? 'TRENDING' : 'RANGING';
        
        // Base weights
        const baseWeights = { momentum: 1.0, meanReversion: 1.0 };
        
        // Get adjusted weights from RL
        const state = rlOptimizer.getState(regime, 0.5, 5.0, 0.02);
        const adjustedWeights = rlOptimizer.adjustWeights(baseWeights, state);
        
        // Generate signal
        const signal = momentum > 0 ? 'CALL' : 'PUT';
        const confidence = Math.min(10, Math.abs(momentum) * 1000 + 5);
        
        return {
            signal,
            confidence,
            regime,
            weights: adjustedWeights
        };
    }

    /**
     * Calculate win rate from trade list
     */
    calculateWinRate(trades) {
        if (trades.length === 0) return 0.5;
        const wins = trades.filter(t => t.pnl > 0).length;
        return wins / trades.length;
    }

    /**
     * Calculate Sharpe ratio
     */
    calculateSharpe(returns, riskFree = 0) {
        if (returns.length < 2) return 0;
        const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((sum, r) => sum + Math.pow(r - avg, 2), 0) / returns.length;
        const std = Math.sqrt(variance);
        return std < 0.001 ? 0 : (avg - riskFree) / std * Math.sqrt(252); // annualized
    }

    /**
     * Calculate maximum drawdown
     */
    calculateMaxDrawdown(equity) {
        if (!equity || equity.length < 2) return 0;
        
        let peak = equity[0];
        let maxDD = 0;
        
        for (let val of equity) {
            peak = Math.max(peak, val);
            const dd = peak > 0 ? (peak - val) / peak : 0;
            maxDD = Math.max(maxDD, dd);
        }
        
        return maxDD;
    }

    /**
     * Calculate volatility from ticks
     */
    calculateVolatility(ticks, window = 20) {
        if (ticks.length < window) return 0;
        const recent = ticks.slice(-window);
        const returns = [];
        
        for (let i = 1; i < recent.length; i++) {
            if (recent[i - 1] > 0) {
                returns.push(Math.log(recent[i].price / recent[i - 1].price));
            }
        }
        
        if (returns.length < 2) return 0;
        
        const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((sum, r) => sum + Math.pow(r - avg, 2), 0) / returns.length;
        return Math.sqrt(variance);
    }

    /**
     * Generate equity curve report
     */
    generateReport(results) {
        const finalCapital = this.equityCurve[this.equityCurve.length - 1];
        const totalReturn = ((finalCapital - this.initialCapital) / this.initialCapital) * 100;
        
        return {
            initialCapital: this.initialCapital,
            finalCapital,
            totalReturn: totalReturn.toFixed(2) + '%',
            totalTrades: results.trades.length,
            winRate: (results.winRate * 100).toFixed(2) + '%',
            sharpeRatio: results.sharpe.toFixed(3),
            maxDrawdown: (results.maxDrawdown * 100).toFixed(2) + '%',
            iterations: results.iterations,
            equityPoints: this.equityCurve.length
        };
    }
}

module.exports = AdaptiveBacktester;
