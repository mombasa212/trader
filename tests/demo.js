/**
 * Demo script - Test the RL Adaptive Trading Engine
 */

const RLWeightOptimizer = require('../src/rlWeightOptimizer');
const AdaptiveBacktester = require('../src/backtestEngine');
const PerformanceMonitor = require('../src/performanceMonitor');
const LiveAdaptiveEngine = require('../src/liveAdaptiveEngine');

// Generate synthetic price data
function generateSyntheticData(numPoints = 2000, startPrice = 100) {
    const data = [];
    let price = startPrice;
    
    for (let i = 0; i < numPoints; i++) {
        // Random walk with slight upward drift
        const change = (Math.random() - 0.48) * 0.5;
        price += change;
        price = Math.max(10, price); // Floor
        
        data.push({
            timestamp: Date.now() - (numPoints - i) * 60000,
            price: parseFloat(price.toFixed(4)),
            volume: Math.floor(Math.random() * 1000)
        });
    }
    
    return data;
}

async function runDemo() {
    console.log('='.repeat(60));
    console.log('🚀 RL ADAPTIVE TRADING ENGINE - DEMO');
    console.log('='.repeat(60));
    
    // ========== PART 1: RL Weight Optimizer Demo ==========
    console.log('\n📊 PART 1: RL Weight Optimizer');
    console.log('-'.repeat(40));
    
    const rlOptimizer = new RLWeightOptimizer({ lr: 0.02, epsilon: 0.1 });
    
    // Simulate some learning iterations
    const states = ['TRENDING', 'RANGING'];
    const trades = [];
    
    for (let i = 0; i < 100; i++) {
        const regime = states[Math.floor(Math.random() * states.length)];
        const winRate = 0.4 + Math.random() * 0.3;
        const confidence = 3 + Math.random() * 5;
        const volatility = 0.01 + Math.random() * 0.03;
        
        const state = rlOptimizer.getState(regime, winRate, confidence, volatility);
        const action = rlOptimizer.chooseAction(state);
        
        // Simulate reward
        const pnl = (Math.random() - 0.45) * 10; // Slightly positive edge
        trades.push({ pnl, risk: 1 });
        const reward = rlOptimizer.calculateReward(trades);
        
        const nextState = rlOptimizer.getState(regime, winRate + 0.01, confidence, volatility);
        rlOptimizer.update(state, action, reward, nextState);
        rlOptimizer.step();
    }
    
    console.log('RL Optimizer Stats:', JSON.stringify(rlOptimizer.getStats(), null, 2));
    
    // Test weight adjustment
    const baseWeights = { momentum: 1.0, meanReversion: 1.0, volatility: 1.0 };
    const testState = rlOptimizer.getState('TRENDING', 0.55, 6.0, 0.02);
    const adjustedWeights = rlOptimizer.adjustWeights(baseWeights, testState);
    console.log('Base Weights:', baseWeights);
    console.log('Adjusted Weights:', adjustedWeights);
    
    // ========== PART 2: Backtesting Demo ==========
    console.log('\n🧪 PART 2: Walk-Forward Backtesting');
    console.log('-'.repeat(40));
    
    const syntheticData = generateSyntheticData(2000, 100);
    console.log(`Generated ${syntheticData.length} synthetic data points`);
    console.log(`Price range: ${Math.min(...syntheticData.map(d => d.price)).toFixed(2)} - ${Math.max(...syntheticData.map(d => d.price)).toFixed(2)}`);
    
    const backtester = new AdaptiveBacktester(syntheticData, 10000);
    
    const results = await backtester.walkForwardTest({
        trainWindow: 500,
        testWindow: 100,
        step: 50,
        totalIterations: 20
    });
    
    const report = backtester.generateReport(results);
    console.log('\n📈 Backtest Report:');
    console.log(JSON.stringify(report, null, 2));
    
    // ========== PART 3: Performance Monitor Demo ==========
    console.log('\n📉 PART 3: Performance Monitor & Drift Detection');
    console.log('-'.repeat(40));
    
    const monitor = new PerformanceMonitor({
        winRateDrop: 0.15,
        sharpeDecline: 0.5,
        driftWindow: 50
    });
    
    // Set baseline
    monitor.setBaseline({
        winRate: 0.55,
        sharpe: 1.2,
        avgConfidence: 5.5,
        confidenceCorrelation: 0.25
    });
    
    // Simulate trades
    for (let i = 0; i < 100; i++) {
        const pnl = (Math.random() - 0.45) * 5; // Slightly positive
        monitor.recordTrade({
            tradeId: `trade_${i}`,
            pnl,
            confidence: 4 + Math.random() * 4,
            regime: Math.random() > 0.5 ? 'TRENDING' : 'RANGING'
        });
    }
    
    const summary = monitor.getSummary();
    console.log('Monitor Summary:', JSON.stringify(summary, null, 2));
    
    const drift = monitor.checkDrift();
    console.log('Drift Check:', drift.status);
    if (drift.alerts && drift.alerts.length > 0) {
        console.log('Alerts:', drift.alerts);
    }
    
    // ========== PART 4: Live Engine Status ==========
    console.log('\n🔄 PART 4: Live Adaptive Engine');
    console.log('-'.repeat(40));
    
    const engine = new LiveAdaptiveEngine({
        capital: 10000,
        maxConcurrentTrades: 3,
        dailyLossLimit: 0.05,
        confidenceFloor: 4.0
    });
    
    console.log('Initial Engine Status:', JSON.stringify(engine.getStatus(), null, 2));
    
    // ========== Final Summary ==========
    console.log('\n' + '='.repeat(60));
    console.log('✅ DEMO COMPLETE');
    console.log('='.repeat(60));
    console.log('\nKey Components Verified:');
    console.log('  ✓ RL Weight Optimizer - Q-learning with epsilon-greedy policy');
    console.log('  ✓ Walk-Forward Backtester - Train/test split optimization');
    console.log('  ✓ Performance Monitor - Drift detection and alerts');
    console.log('  ✓ Live Adaptive Engine - Full orchestration layer');
    console.log('\nNext Steps:');
    console.log('  1. Run "npm run backtest" for extended backtesting');
    console.log('  2. Integrate your broker API in executeTrade()');
    console.log('  3. Customize signal generation in makeDecision()');
    console.log('  4. Deploy with proper risk management guardrails');
    console.log('');
}

// Handle errors gracefully
runDemo().catch(err => {
    console.error('Demo error:', err);
    process.exit(1);
});
