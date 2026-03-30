/**
 * Performance Monitor
 * Drift detection and performance monitoring for live trading
 */

class PerformanceMonitor {
    constructor(config = {}) {
        this.alertThresholds = {
            winRateDrop: config.winRateDrop || 0.15,       // 15% drop triggers alert
            sharpeDecline: config.sharpeDecline || 0.5,     // Sharpe drops below 0.5
            driftWindow: config.driftWindow || 200,         // trades to compare
            confidenceDecay: config.confidenceDecay || 0.3  // confidence vs actual correlation drop
        };
        
        this.baseline = null;
        this.recentTrades = [];
        this.alertHistory = [];
    }

    /**
     * Set baseline from initial backtest or early live trades
     */
    setBaseline(metrics) {
        this.baseline = {
            winRate: metrics.winRate,
            sharpe: metrics.sharpe,
            avgConfidence: metrics.avgConfidence || 5.0,
            confidenceCorrelation: metrics.confidenceCorrelation || 0.25,
            timestamp: Date.now()
        };
    }

    /**
     * Record new trade outcome
     */
    recordTrade(trade) {
        this.recentTrades.push({
            tradeId: trade.tradeId,
            pnl: trade.pnl,
            risk: trade.risk || Math.abs(trade.pnl) * 0.5,
            confidence: trade.confidence || 5.0,
            regime: trade.regime || 'UNKNOWN',
            timestamp: Date.now()
        });
        
        // Keep window bounded (2x drift window for history)
        const maxHistory = this.alertThresholds.driftWindow * 2;
        if (this.recentTrades.length > maxHistory) {
            this.recentTrades = this.recentTrades.slice(-maxHistory);
        }
    }

    /**
     * Check for performance degradation
     */
    checkDrift() {
        if (!this.baseline || this.recentTrades.length < this.alertThresholds.driftWindow) {
            return { status: 'insufficient_data' };
        }

        const recent = this.recentTrades.slice(-this.alertThresholds.driftWindow);
        const recentWinRate = recent.filter(t => t.pnl > 0).length / recent.length;
        const recentReturns = recent.map(t => t.risk > 0 ? t.pnl / t.risk : 0);
        const recentSharpe = this.calculateSharpe(recentReturns);
        
        // Check if confidence still predicts outcomes
        const highConf = recent.filter(t => t.confidence >= 7);
        const lowConf = recent.filter(t => t.confidence < 5);
        const highWinRate = highConf.length ? highConf.filter(t => t.pnl > 0).length / highConf.length : 0;
        const lowWinRate = lowConf.length ? lowConf.filter(t => t.pnl > 0).length / lowConf.length : 0;
        const confidenceCorrelation = highWinRate - lowWinRate; // should be positive

        const alerts = [];
        
        // Win rate degradation
        if (recentWinRate < this.baseline.winRate * (1 - this.alertThresholds.winRateDrop)) {
            alerts.push({
                type: 'WIN_RATE_DROP',
                severity: 'HIGH',
                message: `Win rate dropped from ${(this.baseline.winRate * 100).toFixed(1)}% to ${(recentWinRate * 100).toFixed(1)}%`,
                action: 'Consider reducing position size or retraining weights',
                timestamp: Date.now()
            });
        }
        
        // Sharpe ratio degradation
        if (recentSharpe < this.alertThresholds.sharpeDecline) {
            alerts.push({
                type: 'SHARPE_DECLINE',
                severity: 'MEDIUM',
                message: `Sharpe ratio: ${recentSharpe.toFixed(2)} (threshold: ${this.alertThresholds.sharpeDecline})`,
                action: 'Review regime detection or signal weighting',
                timestamp: Date.now()
            });
        }
        
        // Confidence predictive power decay
        if (confidenceCorrelation < this.baseline.confidenceCorrelation - this.alertThresholds.confidenceDecay) {
            alerts.push({
                type: 'CONFIDENCE_DECAY',
                severity: 'HIGH',
                message: 'Confidence scores no longer predict outcomes reliably',
                action: 'Retrain adaptive weights or check for regime shift',
                timestamp: Date.now()
            });
        }

        // Store alerts in history
        if (alerts.length > 0) {
            this.alertHistory.push(...alerts);
            // Keep last 100 alerts
            if (this.alertHistory.length > 100) {
                this.alertHistory = this.alertHistory.slice(-100);
            }
        }

        return {
            status: alerts.length ? 'ALERT' : 'OK',
            metrics: {
                recentWinRate: (recentWinRate * 100).toFixed(2) + '%',
                recentSharpe: recentSharpe.toFixed(3),
                confidenceCorrelation: confidenceCorrelation.toFixed(3),
                tradeCount: recent.length
            },
            alerts
        };
    }

    /**
     * Check if auto-recalibration should be triggered
     */
    shouldRecalibrate() {
        const drift = this.checkDrift();
        if (drift.status !== 'ALERT') return false;
        
        // Only recalibrate if HIGH severity alerts exist
        return drift.alerts.some(a => a.severity === 'HIGH');
    }

    /**
     * Get current performance summary
     */
    getSummary() {
        if (this.recentTrades.length < 10) {
            return { status: 'warming_up', tradeCount: this.recentTrades.length };
        }

        const recent = this.recentTrades.slice(-this.alertThresholds.driftWindow);
        const wins = recent.filter(t => t.pnl > 0).length;
        const losses = recent.filter(t => t.pnl < 0).length;
        const totalPnl = recent.reduce((sum, t) => sum + t.pnl, 0);
        
        const returns = recent.map(t => t.risk > 0 ? t.pnl / t.risk : 0);
        const sharpe = this.calculateSharpe(returns);
        
        // Group by regime
        const byRegime = {};
        for (let trade of recent) {
            const regime = trade.regime || 'UNKNOWN';
            if (!byRegime[regime]) {
                byRegime[regime] = { trades: 0, wins: 0, pnl: 0 };
            }
            byRegime[regime].trades++;
            if (trade.pnl > 0) byRegime[regime].wins++;
            byRegime[regime].pnl += trade.pnl;
        }

        return {
            status: 'active',
            totalTrades: recent.length,
            wins,
            losses,
            winRate: ((wins / recent.length) * 100).toFixed(2) + '%',
            totalPnl: totalPnl.toFixed(4),
            sharpeRatio: sharpe.toFixed(3),
            byRegime,
            baselineComparison: this.baseline ? {
                baselineWinRate: (this.baseline.winRate * 100).toFixed(2) + '%',
                deviation: (((wins / recent.length) - this.baseline.winRate) * 100).toFixed(2) + '%'
            } : null
        };
    }

    /**
     * Calculate Sharpe ratio
     */
    calculateSharpe(returns, riskFree = 0) {
        if (returns.length < 2) return 0;
        const validReturns = returns.filter(r => isFinite(r));
        if (validReturns.length < 2) return 0;
        
        const avg = validReturns.reduce((a, b) => a + b, 0) / validReturns.length;
        const variance = validReturns.reduce((sum, r) => sum + Math.pow(r - avg, 2), 0) / validReturns.length;
        const std = Math.sqrt(variance);
        return std < 0.001 ? 0 : (avg - riskFree) / std * Math.sqrt(252);
    }

    /**
     * Get alert history
     */
    getAlertHistory(limit = 20) {
        return this.alertHistory.slice(-limit);
    }

    /**
     * Reset monitor state
     */
    reset() {
        this.recentTrades = [];
        this.alertHistory = [];
        this.baseline = null;
    }

    /**
     * Export state for persistence
     */
    export() {
        return {
            baseline: this.baseline,
            recentTrades: this.recentTrades.slice(-100), // Last 100 trades
            alertHistory: this.alertHistory.slice(-50),   // Last 50 alerts
            thresholds: this.alertThresholds
        };
    }

    /**
     * Import state from persistence
     */
    import(data) {
        if (data.baseline) this.baseline = data.baseline;
        if (data.recentTrades) this.recentTrades = data.recentTrades;
        if (data.alertHistory) this.alertHistory = data.alertHistory;
        if (data.thresholds) {
            this.alertThresholds = { ...this.alertThresholds, ...data.thresholds };
        }
    }
}

module.exports = PerformanceMonitor;
