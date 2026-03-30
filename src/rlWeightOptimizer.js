/**
 * RL Weight Optimizer
 * Reinforcement Learning layer for adaptive weight optimization
 * Uses Q-learning to adjust signal weights based on regime and performance
 */

class RLWeightOptimizer {
    constructor(config = {}) {
        this.learningRate = config.lr || 0.01;
        this.discount = config.gamma || 0.95;  // future reward importance
        this.epsilon = config.epsilon || 0.1;   // exploration rate
        this.decay = config.decay || 0.995;     // epsilon decay
        
        // Initialize weights for each signal-regime pair
        this.weights = {};
        this.targetWeights = {};
        
        // Action space: adjust weight by [-0.1, -0.05, 0, +0.05, +0.1]
        this.actions = [-0.1, -0.05, 0, 0.05, 0.1];
        
        // Q-table: state -> action -> value
        this.qTable = new Map();
        
        // Tracking
        this.totalUpdates = 0;
        this.lastState = null;
    }

    /**
     * Create discretized state from regime and performance metrics
     */
    getState(regime, recentWinRate, avgConfidence, volatility) {
        return JSON.stringify({
            regime: regime || 'UNKNOWN',
            winBin: Math.max(0, Math.min(10, Math.floor(recentWinRate * 10))),      // 0-10
            confBin: Math.max(0, Math.min(5, Math.floor(avgConfidence / 2))),       // 0-5
            volBin: Math.max(0, Math.min(5, Math.floor(volatility * 5)))            // 0-5
        });
    }

    /**
     * Choose action using epsilon-greedy policy
     */
    chooseAction(state) {
        if (Math.random() < this.epsilon) {
            return this.actions[Math.floor(Math.random() * this.actions.length)];
        }
        
        const qValues = this.qTable.get(state) || this.actions.map(() => 0);
        const maxQ = Math.max(...qValues);
        
        // Break ties randomly among best actions
        const bestActions = qValues
            .map((v, i) => v === maxQ ? i : -1)
            .filter(i => i >= 0);
        
        return this.actions[bestActions[Math.floor(Math.random() * bestActions.length)]];
    }

    /**
     * Calculate risk-adjusted reward from recent trades
     */
    calculateReward(trades, window = 10) {
        const recent = trades.slice(-window);
        if (recent.length < 3) return 0;
        
        const returns = recent.map(t => t.risk > 0 ? t.pnl / t.risk : 0);
        const validReturns = returns.filter(r => isFinite(r));
        
        if (validReturns.length < 3) return 0;
        
        const avgReturn = validReturns.reduce((a, b) => a + b, 0) / validReturns.length;
        const variance = validReturns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / validReturns.length;
        const stdDev = Math.sqrt(variance);
        
        // Sharpe-like reward, penalize high variance
        return stdDev < 0.01 ? avgReturn : avgReturn / (stdDev + 0.1);
    }

    /**
     * Update Q-table using Q-learning update rule
     */
    update(state, action, reward, nextState) {
        const actionIdx = this.actions.indexOf(action);
        if (actionIdx === -1) return;
        
        // Initialize Q-values if needed
        if (!this.qTable.has(state)) {
            this.qTable.set(state, this.actions.map(() => 0));
        }
        if (!this.qTable.has(nextState)) {
            this.qTable.set(nextState, this.actions.map(() => 0));
        }
        
        const currentQ = this.qTable.get(state)[actionIdx];
        const maxNextQ = Math.max(...this.qTable.get(nextState));
        
        // Q-learning update: Q(s,a) ← Q(s,a) + α[r + γ·max(Q(s',a')) - Q(s,a)]
        const newQ = currentQ + this.learningRate * (
            reward + this.discount * maxNextQ - currentQ
        );
        
        this.qTable.get(state)[actionIdx] = newQ;
        this.totalUpdates++;
        this.lastState = state;
    }

    /**
     * Apply learned adjustments to base weights
     */
    adjustWeights(baseWeights, state) {
        const qValues = this.qTable.get(state);
        if (!qValues || qValues.every(v => v === 0)) return baseWeights;
        
        const bestActionIdx = qValues.indexOf(Math.max(...qValues));
        const adjustment = this.actions[bestActionIdx];
        
        // Apply adjustment multiplicatively with bounds
        const adjusted = {};
        for (let signal in baseWeights) {
            const newWeight = baseWeights[signal] * (1 + adjustment);
            adjusted[signal] = Math.max(0.3, Math.min(3.0, newWeight));
        }
        
        return adjusted;
    }

    /**
     * Decay exploration over time
     */
    step() {
        this.epsilon *= this.decay;
        this.epsilon = Math.max(0.01, this.epsilon);
    }

    /**
     * Get current Q-table statistics
     */
    getStats() {
        const states = Array.from(this.qTable.keys());
        const allQValues = [];
        
        for (let state of states) {
            allQValues.push(...this.qTable.get(state));
        }
        
        return {
            totalStates: states.length,
            totalUpdates: this.totalUpdates,
            epsilon: this.epsilon,
            avgQValue: allQValues.length ? allQValues.reduce((a, b) => a + b, 0) / allQValues.length : 0,
            maxQValue: allQValues.length ? Math.max(...allQValues) : 0,
            minQValue: allQValues.length ? Math.min(...allQValues) : 0
        };
    }

    /**
     * Export Q-table for persistence
     */
    export() {
        const obj = {};
        for (let [key, value] of this.qTable.entries()) {
            obj[key] = value;
        }
        return {
            qTable: obj,
            epsilon: this.epsilon,
            totalUpdates: this.totalUpdates
        };
    }

    /**
     * Import Q-table from persistence
     */
    import(data) {
        if (data.qTable) {
            this.qTable = new Map(Object.entries(data.qTable));
        }
        if (data.epsilon !== undefined) {
            this.epsilon = data.epsilon;
        }
        if (data.totalUpdates !== undefined) {
            this.totalUpdates = data.totalUpdates;
        }
    }
}

module.exports = RLWeightOptimizer;
