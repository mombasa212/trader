// src/deriv/liveTradingBot.js
const DerivClient = require('./derivClient');

class LiveTradingBot {
    constructor(config) {
        this.client = new DerivClient(config.appId);
        this.config = config;
        
        // Trading state
        this.isTrading = false;
        this.isPaused = false;
        this.tickBuffer = new Map(); // symbol -> [ticks]
        this.maxTicksPerSymbol = 500;
        
        // Risk management
        this.dailyPnL = 0;
        this.consecutiveLosses = 0;
        this.openPositions = new Map();
        this.maxConcurrentTrades = config.maxConcurrentTrades || 3;
        this.dailyLossLimit = config.dailyLossLimit || 0.05; // 5% of capital
        this.tradeCooldown = config.tradeCooldown || 60000; // 1 minute after loss
        this.lastTradeTime = 0;
        
        // Circuit breaker
        this.circuitBreakerActive = false;
        this.circuitBreakerUntil = 0;
        
        // Performance tracking
        this.tradesToday = [];
        this.totalTrades = 0;
        this.totalWins = 0;
        
        // Event handlers
        this.client.on('tick', (tick) => this.handleTick(tick));
        this.client.on('trade_executed', (trade) => this.handleTradeExecuted(trade));
        this.client.on('trade_closed', (contract) => this.handleTradeClosed(contract));
        this.client.on('trade_update', (contract) => this.handleTradeUpdate(contract));
    }

    // Initialize and start trading
    async start(token) {
        console.log('🚀 Starting Live Trading Bot...');
        
        try {
            // Login to Deriv
            await this.client.login(token);
            
            // Wait for assets to be fetched
            await this.waitForAssets();
            
            // Subscribe to all synthetic assets
            await this.subscribeAllSynthetics();
            
            // Start trading loop
            this.isTrading = true;
            this.isPaused = false;
            
            console.log('✅ Bot is now LIVE and monitoring markets...');
            
            // Start health check interval
            setInterval(() => this.healthCheck(), 60000); // Every minute
            
            return true;
            
        } catch (err) {
            console.error('❌ Failed to start bot:', err.message);
            throw err;
        }
    }

    // Wait for available assets to be loaded
    async waitForAssets(timeout = 30000) {
        const start = Date.now();
        while (this.client.availableAssets.length === 0) {
            if (Date.now() - start > timeout) {
                throw new Error('Timeout waiting for assets');
            }
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }

    // Subscribe to all synthetic assets
    async subscribeAllSynthetics() {
        const synthetics = this.client.availableAssets.filter(
            s => s.market === 'synthetic_index' || 
                 s.symbol.includes('R_') || 
                 s.symbol.includes('1HZ') ||
                 s.symbol.includes('25') ||
                 s.symbol.includes('50') ||
                 s.symbol.includes('75') ||
                 s.symbol.includes('100')
        );

        console.log(`📡 Subscribing to ${synthetics.length} synthetic assets...`);
        
        for (const asset of synthetics) {
            this.client.subscribeTicks(asset.symbol, (tick) => {
                this.bufferTick(tick);
            });
        }
        
        console.log('✅ All synthetic assets subscribed');
    }

    // Buffer incoming ticks
    bufferTick(tick) {
        const symbol = tick.symbol;
        
        if (!this.tickBuffer.has(symbol)) {
            this.tickBuffer.set(symbol, []);
        }
        
        const buffer = this.tickBuffer.get(symbol);
        buffer.push({
            time: tick.epoch,
            price: tick.quote,
            ask: tick.ask,
            bid: tick.bid
        });
        
        // Keep buffer bounded
        if (buffer.length > this.maxTicksPerSymbol) {
            buffer.shift();
        }
    }

    // Handle incoming tick - main decision loop
    async handleTick(tick) {
        if (!this.isTrading || this.isPaused || this.circuitBreakerActive) {
            return;
        }

        const symbol = tick.symbol;
        const ticks = this.tickBuffer.get(symbol);
        
        // Need enough data for analysis
        if (!ticks || ticks.length < 100) {
            return;
        }

        // Check if we can trade more
        if (this.openPositions.size >= this.maxConcurrentTrades) {
            return;
        }

        // Check cooldown
        if (Date.now() - this.lastTradeTime < this.tradeCooldown) {
            return;
        }

        // Analyze and potentially trade
        await this.analyzeAndTrade(symbol, ticks);
    }

    // Analyze market and execute trade if conditions met
    async analyzeAndTrade(symbol, ticks) {
        // Import your existing adaptive engine logic
        const { AdaptiveTradingEngine } = require('../adaptiveTradingEngine');
        
        // Create temporary engine instance for analysis
        const engine = new AdaptiveTradingEngine();
        
        // Get recent ticks for analysis
        const recentTicks = ticks.slice(-100);
        
        // Run decision logic (adapted from your existing engine)
        const decision = await this.makeDecision(symbol, recentTicks, engine);
        
        if (!decision || decision.confidence < this.config.minConfidence || 4.0) {
            return;
        }

        // Check risk limits before executing
        if (!this.checkRiskLimits(decision)) {
            return;
        }

        // Execute trade
        await this.executeDecision(decision, symbol);
    }

    // Make trading decision using your adaptive engine logic
    async makeDecision(symbol, ticks, engine) {
        try {
            // Detect regime
            const regime = this.detectRegime(ticks);
            
            // Get signal from your adaptive engine
            const signalData = await engine.decide(ticks, 'AUTO', symbol);
            
            if (!signalData) {
                return null;
            }

            // Apply RL weight adjustments if optimizer is available
            let adjustedConfidence = signalData.confidence;
            if (this.rlOptimizer) {
                const state = this.rlOptimizer.getState(
                    regime,
                    engine.bayesian?.getProbability()?.winProb || 0.5,
                    signalData.confidence,
                    this.calculateVolatility(ticks)
                );
                const adjustedWeights = this.rlOptimizer.adjustWeights({}, state);
                // Adjust confidence based on learned weights
                adjustedConfidence = signalData.confidence * (1 + (adjustedWeights[signalData.signal] || 0));
            }

            return {
                signal: signalData.signal, // 'CALL' or 'PUT'
                confidence: Math.min(10, Math.max(0, adjustedConfidence)),
                regime,
                symbol,
                entryPrice: ticks[ticks.length - 1].price,
                timestamp: Date.now()
            };
            
        } catch (err) {
            console.error('Error making decision:', err);
            return null;
        }
    }

    // Detect market regime from ticks
    detectRegime(ticks) {
        if (ticks.length < 20) return 'UNKNOWN';
        
        const prices = ticks.map(t => t.price);
        const returns = [];
        for (let i = 1; i < prices.length; i++) {
            returns.push((prices[i] - prices[i-1]) / prices[i-1]);
        }
        
        // Calculate volatility
        const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((a, b) => a + Math.pow(b - avgReturn, 2), 0) / returns.length;
        const volatility = Math.sqrt(variance);
        
        // Calculate trend strength
        const firstHalf = prices.slice(0, Math.floor(prices.length / 2));
        const secondHalf = prices.slice(Math.floor(prices.length / 2));
        const firstAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
        const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
        const trendStrength = (secondAvg - firstAvg) / firstAvg;
        
        // Classify regime
        if (volatility > 0.001) {
            return trendStrength > 0.0005 ? 'HIGH_VOL_UPTREND' : 
                   trendStrength < -0.0005 ? 'HIGH_VOL_DOWNTREND' : 'HIGH_VOL_RANGE';
        } else {
            return trendStrength > 0.0002 ? 'LOW_VOL_UPTREND' : 
                   trendStrength < -0.0002 ? 'LOW_VOL_DOWNTREND' : 'LOW_VOL_RANGE';
        }
    }

    // Calculate volatility from ticks
    calculateVolatility(ticks) {
        if (ticks.length < 20) return 0;
        const prices = ticks.map(t => t.price);
        const returns = [];
        for (let i = 1; i < prices.length; i++) {
            returns.push(Math.log(prices[i] / prices[i-1]));
        }
        const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
        return Math.sqrt(returns.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / returns.length);
    }

    // Check risk limits before trading
    checkRiskLimits(decision) {
        // Check circuit breaker
        if (this.circuitBreakerActive && Date.now() < this.circuitBreakerUntil) {
            console.log('⚠️  Circuit breaker active - trading paused');
            return false;
        }

        // Check daily loss limit
        const capital = this.client.accountInfo.balance || 1000;
        if (this.dailyPnL < -capital * this.dailyLossLimit) {
            console.log('⚠️  Daily loss limit reached - stopping trading');
            this.isPaused = true;
            return false;
        }

        // Check consecutive losses
        if (this.consecutiveLosses >= 3) {
            console.log('⚠️  3 consecutive losses - activating 1h cooldown');
            this.circuitBreakerActive = true;
            this.circuitBreakerUntil = Date.now() + 3600000; // 1 hour
            return false;
        }

        // Check minimum confidence threshold
        if (decision.confidence < 4.0) {
            return false;
        }

        return true;
    }

    // Execute trading decision
    async executeDecision(decision, symbol) {
        const capital = this.client.accountInfo.balance || 1000;
        
        // Calculate position size (1% risk per trade)
        const stakeAmount = capital * 0.01;
        
        // Duration based on timeframe (default 5 minutes)
        const duration = 5;
        
        console.log(`🎯 Executing ${decision.signal} on ${symbol} with confidence ${decision.confidence.toFixed(1)}`);
        
        try {
            const trade = await this.client.executeTrade({
                symbol,
                amount: stakeAmount,
                direction: decision.signal,
                duration,
                durationUnit: 'm'
            });
            
            // Track open position
            this.openPositions.set(trade.contract_id, {
                ...decision,
                contractId: trade.contract_id,
                stake: stakeAmount,
                entryTime: Date.now()
            });
            
            this.lastTradeTime = Date.now();
            this.totalTrades++;
            
            return trade;
            
        } catch (err) {
            console.error('❌ Trade execution failed:', err.message);
            return null;
        }
    }

    // Handle trade executed event
    handleTradeExecuted(trade) {
        console.log(`📝 Trade opened: Contract ID ${trade.contract_id}, Stake: ${trade.buy_price}`);
    }

    // Handle trade update (while open)
    handleTradeUpdate(contract) {
        const position = this.openPositions.get(contract.contract_id);
        if (!position) return;
        
        // Update position with current data
        position.currentProfit = contract.profit;
        position.currentValue = contract.current_spot;
        
        // Log significant movements
        if (Math.abs(contract.profit) > position.stake * 0.5) {
            console.log(`📊 Position ${contract.contract_id}: PnL = ${contract.profit.toFixed(2)}`);
        }
    }

    // Handle trade closed event
    async handleTradeClosed(contract) {
        const position = this.openPositions.get(contract.contract_id);
        if (!position) return;
        
        const profit = contract.profit;
        const isWin = profit > 0;
        
        console.log(`💰 Trade closed: Contract ${contract.contract_id}, PnL: ${profit.toFixed(2)}`);
        
        // Update statistics
        if (isWin) {
            this.totalWins++;
            this.consecutiveLosses = 0;
        } else {
            this.consecutiveLosses++;
        }
        
        this.dailyPnL += profit;
        this.tradesToday.push({
            contractId: contract.contract_id,
            symbol: position.symbol,
            signal: position.signal,
            profit,
            closeTime: Date.now()
        });
        
        // Remove from open positions
        this.openPositions.delete(contract.contract_id);
        
        // Trigger RL learning if optimizer exists
        if (this.rlOptimizer) {
            await this.learnFromTrade(position, profit);
        }
    }

    // Learn from trade outcome
    async learnFromTrade(position, profit) {
        // Implement RL update logic here
        const outcome = profit > 0 ? 1 : profit < 0 ? -1 : 0;
        
        if (this.rlOptimizer && this.adaptiveEngine) {
            const state = this.rlOptimizer.getState(
                position.regime,
                this.adaptiveEngine.bayesian?.getProbability()?.winProb || 0.5,
                position.confidence,
                this.calculateVolatility(this.tickBuffer.get(position.symbol) || [])
            );
            
            const reward = this.rlOptimizer.calculateReward([{
                pnl: profit,
                risk: position.stake
            }]);
            
            // Update Q-table
            const action = this.rlOptimizer.chooseAction(state);
            const nextState = state; // Simplified
            this.rlOptimizer.update(state, action, reward, nextState);
            this.rlOptimizer.step();
        }
    }

    // Health check - runs every minute
    async healthCheck() {
        // Refresh balance
        await this.client.fetchBalance();
        
        // Check for stale positions
        const now = Date.now();
        for (const [id, position] of this.openPositions.entries()) {
            const age = now - position.entryTime;
            if (age > 3600000) { // 1 hour
                console.log(`⚠️  Stale position detected: ${id}`);
            }
        }
        
        // Log summary
        const winRate = this.totalTrades > 0 ? (this.totalWins / this.totalTrades * 100).toFixed(1) : 0;
        console.log(`📈 Stats: ${this.totalTrades} trades, ${winRate}% win rate, Daily PnL: ${this.dailyPnL.toFixed(2)}`);
        
        // Reset daily PnL at midnight (simplified)
        const hour = new Date().getHours();
        if (hour === 0 && this.tradesToday.length > 0) {
            this.dailyPnL = 0;
            this.tradesToday = [];
            this.consecutiveLosses = 0;
            console.log('🔄 Daily statistics reset');
        }
    }

    // Pause trading
    pause() {
        this.isPaused = true;
        console.log('⏸️  Trading paused');
    }

    // Resume trading
    resume() {
        if (this.circuitBreakerActive && Date.now() < this.circuitBreakerUntil) {
            console.log('⚠️  Cannot resume - circuit breaker still active');
            return;
        }
        this.isPaused = false;
        console.log('▶️  Trading resumed');
    }

    // Stop trading
    stop() {
        this.isTrading = false;
        this.client.disconnect();
        console.log('🛑 Trading stopped');
    }

    // Get current status
    getStatus() {
        return {
            isTrading: this.isTrading,
            isPaused: this.isPaused,
            circuitBreakerActive: this.circuitBreakerActive,
            openPositions: this.openPositions.size,
            balance: this.client.balance,
            dailyPnL: this.dailyPnL,
            totalTrades: this.totalTrades,
            winRate: this.totalTrades > 0 ? (this.totalWins / this.totalTrades * 100).toFixed(1) : 0,
            consecutiveLosses: this.consecutiveLosses
        };
    }
}

module.exports = LiveTradingBot;
