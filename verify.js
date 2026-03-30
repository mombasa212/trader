#!/usr/bin/env node
/**
 * Verification Script for Deriv Trading Bot
 * Run this to verify all components are properly installed
 */

console.log('🔍 Verifying Deriv Trading Bot Installation...\n');

let errors = 0;

// Test 1: Core modules
try {
    const DerivClient = require('./src/deriv/derivClient');
    const LiveTradingBot = require('./src/deriv/liveTradingBot');
    console.log('✅ Deriv modules loaded');
} catch (e) {
    console.error('❌ Deriv modules failed:', e.message);
    errors++;
}

// Test 2: Trading engine
try {
    const { AdaptiveTradingEngine, BayesianConfidenceEngine } = require('./src/adaptiveTradingEngine');
    const engine = new AdaptiveTradingEngine();
    console.log('✅ Adaptive Trading Engine loaded');
} catch (e) {
    console.error('❌ Trading engine failed:', e.message);
    errors++;
}

// Test 3: RL Optimizer
try {
    const RLWeightOptimizer = require('./src/rlWeightOptimizer');
    const rl = new RLWeightOptimizer({ lr: 0.02 });
    console.log('✅ RL Weight Optimizer loaded');
} catch (e) {
    console.error('❌ RL Optimizer failed:', e.message);
    errors++;
}

// Test 4: Performance Monitor
try {
    const PerformanceMonitor = require('./src/performanceMonitor');
    const pm = new PerformanceMonitor();
    console.log('✅ Performance Monitor loaded');
} catch (e) {
    console.error('❌ Performance Monitor failed:', e.message);
    errors++;
}

// Test 5: Backtest Engine
try {
    const AdaptiveBacktester = require('./src/backtestEngine');
    console.log('✅ Backtest Engine loaded');
} catch (e) {
    console.error('❌ Backtest Engine failed:', e.message);
    errors++;
}

// Test 6: Environment check
const fs = require('fs');
if (fs.existsSync('.env')) {
    console.log('✅ .env file found (configured)');
} else if (fs.existsSync('.env.example')) {
    console.log('⚠️  .env not found - copy .env.example to .env and add your token');
} else {
    console.log('❌ No .env configuration found');
    errors++;
}

// Test 7: Dependencies
try {
    require('ws');
    require('dotenv');
    console.log('✅ Dependencies installed (ws, dotenv)');
} catch (e) {
    console.error('❌ Dependencies missing:', e.message);
    errors++;
}

// Summary
console.log('\n' + '='.repeat(50));
if (errors === 0) {
    console.log('✅ ALL CHECKS PASSED - Ready to trade!');
    console.log('\n📝 Next steps:');
    console.log('   1. Add your DERIV_API_TOKEN to .env');
    console.log('   2. Run: npm start');
} else {
    console.log(`❌ ${errors} ERROR(S) FOUND - Please fix before running`);
    process.exit(1);
}
console.log('='.repeat(50));
