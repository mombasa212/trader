// index.js - Main entry point for the Live Deriv Trading Bot
require('dotenv').config();

const LiveTradingBot = require('./src/deriv/liveTradingBot');
const { RLWeightOptimizer } = require('./src/rlWeightOptimizer');
const { PerformanceMonitor } = require('./src/performanceMonitor');

// Configuration from environment variables
const config = {
    appId: parseInt(process.env.DERIV_APP_ID) || 1089,
    token: process.env.DERIV_API_TOKEN,
    
    // Risk management
    maxConcurrentTrades: parseInt(process.env.MAX_CONCURRENT_TRADES) || 3,
    dailyLossLimit: parseFloat(process.env.DAILY_LOSS_LIMIT) || 0.05, // 5%
    tradeCooldown: parseInt(process.env.TRADE_COOLDOWN_MS) || 60000,  // 1 minute
    
    // Trading thresholds
    minConfidence: parseFloat(process.env.MIN_CONFIDENCE) || 4.0,
    
    // RL Optimizer config
    rl: {
        lr: parseFloat(process.env.RL_LEARNING_RATE) || 0.02,
        gamma: parseFloat(process.env.RL_DISCOUNT) || 0.95,
        epsilon: parseFloat(process.env.RL_EPSILON) || 0.1,
        decay: parseFloat(process.env.RL_DECAY) || 0.995
    },
    
    // Monitoring config
    monitoring: {
        winRateDrop: parseFloat(process.env.MONITOR_WINRATE_DROP) || 0.15,
        sharpeDecline: parseFloat(process.env.MONITOR_SHARPE_DECLINE) || 0.5,
        driftWindow: parseInt(process.env.MONITOR_DRIFT_WINDOW) || 200,
        confidenceDecay: parseFloat(process.env.MONITOR_CONFIDENCE_DECAY) || 0.3
    },
    
    // Recalibration
    recalibrationCooldown: parseInt(process.env.RECALIBRATION_COOLDOWN_HOURS) || 24 * 60 * 60 * 1000
};

// Validate configuration
if (!config.token) {
    console.error('❌ ERROR: DERIV_API_TOKEN is required!');
    console.log('\n📝 Set your Deriv API token:');
    console.log('   export DERIV_API_TOKEN="your_token_here"');
    console.log('\n   Or create a .env file with:');
    console.log('   DERIV_API_TOKEN=your_token_here\n');
    process.exit(1);
}

// Initialize components
console.log('🔧 Initializing trading system...\n');

const bot = new LiveTradingBot({
    appId: config.appId,
    maxConcurrentTrades: config.maxConcurrentTrades,
    dailyLossLimit: config.dailyLossLimit,
    tradeCooldown: config.tradeCooldown,
    minConfidence: config.minConfidence
});

// Attach RL optimizer
bot.rlOptimizer = new RLWeightOptimizer(config.rl);
console.log('✅ RL Optimizer initialized');

// Attach performance monitor
bot.monitor = new PerformanceMonitor(config.monitoring);
console.log('✅ Performance Monitor initialized');

// Attach adaptive engine reference for learning
const { AdaptiveTradingEngine } = require('./src/adaptiveTradingEngine');
bot.adaptiveEngine = new AdaptiveTradingEngine();
console.log('✅ Adaptive Trading Engine initialized\n');

// Handle graceful shutdown
process.on('SIGINT', () => {
    console.log('\n\n🛑 Received shutdown signal...');
    bot.stop();
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('\n\n🛑 Received termination signal...');
    bot.stop();
    process.exit(0);
});

// Start the bot
async function main() {
    console.log('🚀 Starting Live Deriv Trading Bot...\n');
    console.log('Configuration:');
    console.log(`   App ID: ${config.appId}`);
    console.log(`   Max Concurrent Trades: ${config.maxConcurrentTrades}`);
    console.log(`   Daily Loss Limit: ${(config.dailyLossLimit * 100).toFixed(1)}%`);
    console.log(`   Min Confidence: ${config.minConfidence}`);
    console.log(`   Trade Cooldown: ${config.tradeCooldown / 1000}s\n`);
    
    try {
        await bot.start(config.token);
        
        console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('✅ BOT IS LIVE AND TRADING');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
        
        // Status reporting interval
        setInterval(() => {
            const status = bot.getStatus();
            console.log('\n📊 STATUS UPDATE:');
            console.log(`   Trading: ${status.isTrading ? '✅' : '❌'}`);
            console.log(`   Paused: ${status.isPaused ? '⏸️' : '▶️'}`);
            console.log(`   Open Positions: ${status.openPositions}`);
            console.log(`   Balance: $${status.balance?.toFixed(2) || 'N/A'}`);
            console.log(`   Daily PnL: $${status.dailyPnL.toFixed(2)}`);
            console.log(`   Total Trades: ${status.totalTrades}`);
            console.log(`   Win Rate: ${status.winRate}%`);
            console.log(`   Consecutive Losses: ${status.consecutiveLosses}`);
            if (status.circuitBreakerActive) {
                const remaining = Math.ceil((bot.circuitBreakerUntil - Date.now()) / 60000);
                console.log(`   ⚠️  CIRCUIT BREAKER ACTIVE (${remaining}m remaining)`);
            }
            console.log('');
        }, 300000); // Every 5 minutes
        
    } catch (err) {
        console.error('\n❌ FATAL ERROR:', err.message);
        console.error(err.stack);
        process.exit(1);
    }
}

// Run
main();
