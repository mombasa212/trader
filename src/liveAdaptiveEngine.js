/**
 * Live Adaptive Engine
 * Main orchestrator for live trading with RL optimization and drift detection
 */

const RLWeightOptimizer = require('./rlWeightOptimizer');
const AdaptiveBacktester = require('./backtestEngine');
const PerformanceMonitor = require('./performanceMonitor');

class LiveAdaptiveEngine {
    constructor(config) {
        this.config = config || {};
        
        // Core components
        this.rlOptimizer = new RLWeightOptimizer(config.rl || {});
        this.monitor = new PerformanceMonitor(config.monitoring || {});
        
        // Trading state
        this.recalibrationCooldown = config.recalibrationCooldown || 24 * 60 * 60 * 1000; // 24h
        this.lastRecalibration = 0;
        this.isLive = false;
        this.isPaused = false;
        
        // Trade management
        this.pendingTrades = {};
        this.completedTrades = [];
        this.tickBuffer = [];
        this.maxTickBuffer = 500;
        
        // Risk configuration
        this.riskConfig = {
            capital: config.capital || 10000,
            minPosition: config.minPosition || 0.01,
            maxPosition: config.maxPosition || 0.1,
            maxConcurrentTrades: config.maxConcurrentTrades || 3,
            dailyLossLimit: config.dailyLossLimit || 0.05,
            stopLossPerTrade: config.stopLossPerTrade || 0.02,
            confidenceFloor: config.confidenceFloor || 4.0
        };
        
        // Daily tracking
        this.dailyPnL = 0;
        this.consecutiveLosses = 0;
        this.circuitBreakerUntil = 0;
        
        // Event handlers
        this.eventHandlers = {
            onTrade: null,
            onAlert: null,
            onRecalibrate: null
        };
    }

    /**
     * Start live trading with data stream
     */
    async startLiveTrading(dataStream, riskConfig) {
        if (this.isLive) {
            console.warn('Engine already running');
            return;
        }

        this.riskConfig = { ...this.riskConfig, ...riskConfig };
        this.isLive = true;
        this.isPaused = false;
        
        console.log(`[LiveAdaptiveEngine] Starting with capital: $${this.riskConfig.capital}`);
        
        // Warm-up: collect initial data before trading
        console.log('[LiveAdaptiveEngine] Warming up...');
        await this.warmup(dataStream, 200);
        
        // Set baseline from warm-up period (simulated)
        const baselineMetrics = this.calculateBaselineMetrics();
        this.monitor.setBaseline(baselineMetrics);
        console.log('[LiveAdaptiveEngine] Baseline set:', baselineMetrics);
        
        // Main trading loop
        const tickHandler = async (tick) => {
            if (!this.isPaused && this.isLive) {
                try {
                    await this.processTick(tick);
                } catch (err) {
                    console.error('[LiveAdaptiveEngine] Trading loop error:', err);
                    this.emitAlert('ERROR', 'Trading loop error', err.message);
                }
            }
        };
        
        dataStream.on('tick', tickHandler);
        this.dataStream = dataStream;
        
        // Periodic health check
        this.healthCheckInterval = setInterval(() => this.healthCheck(), 5 * 60 * 1000);
        
        console.log('[LiveAdaptiveEngine] Live trading started');
    }

    /**
     * Stop live trading
     */
    stopLiveTrading() {
        this.isLive = false;
        this.isPaused = true;
        
        if (this.healthCheckInterval) {
            clearInterval(this.healthCheckInterval);
        }
        
        if (this.dataStream) {
            this.dataStream.removeAllListeners('tick');
        }
        
        console.log('[LiveAdaptiveEngine] Live trading stopped');
    }

    /**
     * Process incoming tick
     */
    async processTick(tick) {
        // Update tick buffer
        this.tickBuffer.push(tick);
        if (this.tickBuffer.length > this.maxTickBuffer) {
            this.tickBuffer.shift();
        }
        
        // Check circuit breakers
        if (this.shouldPauseTrading()) {
            return;
        }
        
        // Check concurrent trade limit
        const openTrades = Object.keys(this.pendingTrades).length;
        if (openTrades >= this.riskConfig.maxConcurrentTrades) {
            return;
        }
        
        // Need enough ticks for decision
        if (this.tickBuffer.length < 100) {
            return;
        }
        
        // Make trading decision
        const decision = this.makeDecision(this.tickBuffer.slice(-100));
        
        if (!decision) {
            return;
        }
        
        // Check confidence floor
        if (decision.confidence < this.riskConfig.confidenceFloor) {
            return;
        }
        
        // Calculate position size
        const positionSize = this.calculatePositionSize(
            decision.confidence,
            0.1, // uncertainty estimate
            this.riskConfig
        );
        
        // Execute trade (placeholder)
        const trade = await this.executeTrade(decision, positionSize, tick);
        
        if (trade) {
            this.pendingTrades[trade.id] = {
                ...decision,
                entryPrice: tick.price,
                timestamp: Date.now(),
                positionSize
            };
            
            console.log(`[LiveAdaptiveEngine] Trade executed: ${decision.signal} @ ${tick.price}`);
            this.emitEvent('onTrade', { type: 'open', trade });
        }
    }

    /**
     * Make trading decision based on recent ticks
     */
    makeDecision(ticks) {
        if (ticks.length < 20) return null;
        
        const currentPrice = ticks[ticks.length - 1].price;
        const prevPrice = ticks[ticks.length - 2].price;
        
        // Simple momentum signal (replace with your actual strategy)
        const momentum = (currentPrice - prevPrice) / prevPrice;
        const regime = Math.abs(momentum) > 0.001 ? 'TRENDING' : 'RANGING';
        
        // Base weights
        const baseWeights = { momentum: 1.0, meanReversion: 1.0 };
        
        // Get adjusted weights from RL
        const state = this.rlOptimizer.getState(
            regime,
            0.5, // estimated win rate
            5.0, // base confidence
            this.calculateVolatility(ticks)
        );
        const adjustedWeights = this.rlOptimizer.adjustWeights(baseWeights, state);
        
        // Generate signal
        const signal = momentum > 0 ? 'CALL' : 'PUT';
        const confidence = Math.min(10, Math.max(1, Math.abs(momentum) * 1000 + 5));
        
        return {
            signal,
            confidence,
            regime,
            weights: adjustedWeights,
            timestamp: Date.now()
        };
    }

    /**
     * Execute trade (placeholder for broker API)
     */
    async executeTrade(decision, positionSize, tick) {
        const tradeId = `trade_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        // In production, this would call your broker API
        return {
            id: tradeId,
            signal: decision.signal,
            entryPrice: tick.price,
            positionSize,
            timestamp: Date.now()
        };
    }

    /**
     * Handle trade close
     */
    async onTradeClose(tradeId, exitPrice) {
        const trade = this.pendingTrades[tradeId];
        if (!trade) {
            console.warn(`[LiveAdaptiveEngine] Trade not found: ${tradeId}`);
            return;
        }
        
        // Calculate outcome
        const pnl = trade.signal === 'CALL' 
            ? (exitPrice - trade.entryPrice) * trade.positionSize
            : (trade.entryPrice - exitPrice) * trade.positionSize;
        
        const outcome = pnl > 0 ? 1 : pnl < 0 ? -1 : 0;
        
        // Update daily PnL
        this.dailyPnL += pnl;
        
        // Track consecutive losses
        if (pnl < 0) {
            this.consecutiveLosses++;
        } else {
            this.consecutiveLosses = 0;
        }
        
        // Record in monitor
        this.monitor.recordTrade({
            tradeId,
            pnl,
            risk: Math.abs(trade.entryPrice * trade.positionSize * 0.01),
            confidence: trade.confidence,
            regime: trade.regime
        });
        
        // RL update
        await this.updateRLWeights(trade, pnl);
        
        // Move to completed
        this.completedTrades.push({
            ...trade,
            exitPrice,
            pnl,
            outcome,
            closedAt: Date.now()
        });
        
        delete this.pendingTrades[tradeId];
        
        console.log(`[LiveAdaptiveEngine] Trade closed: ${tradeId}, PnL: ${pnl.toFixed(4)}`);
        this.emitEvent('onTrade', { type: 'close', tradeId, pnl });
    }

    /**
     * Update RL weights from trade outcome
     */
    async updateRLWeights(trade, pnl) {
        const state = this.rlOptimizer.getState(
            trade.regime,
            this.getRecentWinRate(),
            trade.confidence,
            await this.getCurrentVolatility()
        );
        
        const reward = this.rlOptimizer.calculateReward([{
            pnl,
            risk: Math.abs(trade.entryPrice * trade.positionSize * 0.01)
        }]);
        
        // Estimate next state (simplified)
        const nextState = state; 
        
        const action = this.rlOptimizer.chooseAction(state);
        this.rlOptimizer.update(state, action, reward, nextState);
        this.rlOptimizer.step();
    }

    /**
     * Health check - runs periodically
     */
    async healthCheck() {
        // Check daily loss limit
        if (this.dailyPnL < -this.riskConfig.capital * this.riskConfig.dailyLossLimit) {
            console.warn('[LiveAdaptiveEngine] Daily loss limit reached, pausing trading');
            this.isPaused = true;
            this.emitAlert('DAILY_LOSS_LIMIT', 'Daily loss limit reached', this.dailyPnL);
            return;
        }
        
        // Check circuit breaker
        if (this.consecutiveLosses >= 3) {
            this.circuitBreakerUntil = Date.now() + 60 * 60 * 1000; // 1 hour cooldown
            this.isPaused = true;
            console.warn('[LiveAdaptiveEngine] Circuit breaker triggered (3 consecutive losses)');
            this.emitAlert('CIRCUIT_BREAKER', '3 consecutive losses', 'Trading paused for 1h');
            return;
        }
        
        // Reset at start of new day (simplified)
        const now = new Date();
        if (now.getHours() === 0 && now.getMinutes() < 5) {
            this.dailyPnL = 0;
            this.consecutiveLosses = 0;
        }
        
        // Check for performance drift
        const drift = this.monitor.checkDrift();
        
        if (drift.status === 'ALERT') {
            console.warn('[LiveAdaptiveEngine] Performance alert:', drift.alerts);
            this.emitAlert('PERFORMANCE_DRIFT', 'Drift detected', drift.alerts);
        }
        
        // Auto-recalibrate if needed and cooldown expired
        if (this.monitor.shouldRecalibrate() && 
            Date.now() - this.lastRecalibration > this.recalibrationCooldown) {
            
            console.log('[LiveAdaptiveEngine] Initiating auto-recalibration...');
            await this.recalibrate();
            this.lastRecalibration = Date.now();
        }
    }

    /**
     * Recalibrate the system
     */
    async recalibrate() {
        this.isPaused = true;
        this.emitEvent('onRecalibrate', { status: 'started' });
        
        try {
            // Use recent completed trades as data
            if (this.completedTrades.length < 100) {
                console.warn('[LiveAdaptiveEngine] Insufficient data for recalibration');
                return;
            }
            
            // Create synthetic data from trades
            const syntheticData = this.completedTrades.slice(-500).map(t => ({
                price: t.entryPrice,
                timestamp: t.timestamp
            }));
            
            // Run walk-forward optimization
            const backtester = new AdaptiveBacktester(syntheticData, this.riskConfig.capital);
            const results = await backtester.walkForwardTest({
                trainWindow: 300,
                testWindow: 100,
                totalIterations: 10
            });
            
            console.log('[LiveAdaptiveEngine] Recalibration results:', {
                winRate: results.winRate,
                sharpe: results.sharpe,
                maxDrawdown: results.maxDrawdown
            });
            
            // Update monitor baseline
            this.monitor.setBaseline({
                winRate: results.winRate,
                sharpe: results.sharpe,
                avgConfidence: 5.0,
                confidenceCorrelation: 0.25
            });
            
            this.emitEvent('onRecalibrate', { 
                status: 'completed', 
                results: backtester.generateReport(results)
            });
            
        } catch (err) {
            console.error('[LiveAdaptiveEngine] Recalibration error:', err);
            this.emitAlert('RECALIBRATION_ERROR', 'Recalibration failed', err.message);
        } finally {
            this.isPaused = false;
        }
    }

    /**
     * Calculate position size using Kelly-inspired formula
     */
    calculatePositionSize(confidence, uncertainty, riskConfig) {
        // Convert confidence to edge estimate
        const edge = (confidence / 10) - 0.5;
        
        // Estimate win probability from recent performance
        const winProb = this.getRecentWinRate();
        
        // Fractional Kelly with uncertainty discount
        let kellyFraction = 0;
        if (edge > 0) {
            kellyFraction = (winProb * (1 + edge) - (1 - winProb)) / edge;
        }
        kellyFraction *= (1 - uncertainty); // reduce size when uncertain
        
        // Apply hard limits
        const minSize = riskConfig.minPosition * riskConfig.capital;
        const maxSize = riskConfig.maxPosition * riskConfig.capital;
        
        return Math.max(minSize, Math.min(maxSize, kellyFraction * riskConfig.capital));
    }

    /**
     * Warm up by collecting initial ticks
     */
    async warmup(dataStream, count) {
        return new Promise((resolve) => {
            const ticks = [];
            const handler = (tick) => {
                ticks.push(tick);
                this.tickBuffer.push(tick);
                if (ticks.length >= count) {
                    dataStream.removeListener('tick', handler);
                    resolve(ticks);
                }
            };
            dataStream.on('tick', handler);
        });
    }

    /**
     * Check if trading should be paused
     */
    shouldPauseTrading() {
        if (this.isPaused) return true;
        if (Date.now() < this.circuitBreakerUntil) return true;
        return false;
    }

    /**
     * Get recent win rate
     */
    getRecentWinRate(window = 20) {
        if (this.completedTrades.length < window) {
            return 0.5;
        }
        const recent = this.completedTrades.slice(-window);
        const wins = recent.filter(t => t.pnl > 0).length;
        return wins / recent.length;
    }

    /**
     * Calculate volatility from tick buffer
     */
    calculateVolatility(ticks, window = 20) {
        if (ticks.length < window) return 0.01;
        const recent = ticks.slice(-window);
        const returns = [];
        
        for (let i = 1; i < recent.length; i++) {
            if (recent[i - 1].price > 0) {
                returns.push(Math.log(recent[i].price / recent[i - 1].price));
            }
        }
        
        if (returns.length < 2) return 0.01;
        
        const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((sum, r) => sum + Math.pow(r - avg, 2), 0) / returns.length;
        return Math.sqrt(variance) || 0.01;
    }

    /**
     * Get current volatility (async placeholder)
     */
    async getCurrentVolatility() {
        return this.calculateVolatility(this.tickBuffer);
    }

    /**
     * Calculate baseline metrics (from warm-up or historical)
     */
    calculateBaselineMetrics() {
        return {
            winRate: 0.55, // Default conservative estimate
            sharpe: 1.0,
            avgConfidence: 5.0,
            confidenceCorrelation: 0.25
        };
    }

    /**
     * Emit alerts
     */
    emitAlert(type, message, details) {
        console.log(`[ALERT] ${type}: ${message}`, details);
        if (this.eventHandlers.onAlert) {
            this.eventHandlers.onAlert({ type, message, details, timestamp: Date.now() });
        }
    }

    /**
     * Emit events
     */
    emitEvent(handlerName, data) {
        if (this.eventHandlers[handlerName]) {
            this.eventHandlers[handlerName](data);
        }
    }

    /**
     * Register event handlers
     */
    on(event, handler) {
        if (this.eventHandlers.hasOwnProperty(event)) {
            this.eventHandlers[event] = handler;
        }
        return this;
    }

    /**
     * Get engine status
     */
    getStatus() {
        return {
            isLive: this.isLive,
            isPaused: this.isPaused,
            pendingTrades: Object.keys(this.pendingTrades).length,
            completedTrades: this.completedTrades.length,
            dailyPnL: this.dailyPnL,
            consecutiveLosses: this.consecutiveLosses,
            circuitBreakerUntil: this.circuitBreakerUntil,
            rlStats: this.rlOptimizer.getStats(),
            monitorSummary: this.monitor.getSummary()
        };
    }
}

module.exports = LiveAdaptiveEngine;
