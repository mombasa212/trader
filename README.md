# 🤖 LIVE DERIV TRADING BOT

Fully autonomous RL-powered trading bot for Deriv synthetic indices with real-time market data, adaptive decision making, and comprehensive risk management.

---

## 🚀 QUICK START

### 1. Get Your Deriv API Token

1. Go to [Deriv API Token Page](https://app.deriv.com/account/api-token)
2. Create a new token with **Read** and **Trade** scopes
3. Copy your token

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment

Create a `.env` file:

```bash
cp .env.example .env
```

Edit `.env` and add your token:

```env
DERIV_API_TOKEN=your_actual_token_here
```

### 4. Run the Bot

```bash
node index.js
```

---

## 📁 PROJECT STRUCTURE

```
/workspace
├── index.js                      # Main entry point
├── .env                          # Your configuration (create from .env.example)
├── .env.example                  # Template configuration
├── package.json
├── README.md
│
├── src/
│   ├── deriv/
│   │   ├── derivClient.js        # Deriv API WebSocket client
│   │   └── liveTradingBot.js     # Autonomous trading logic
│   │
│   ├── adaptiveTradingEngine.js  # Signal generation + Bayesian confidence
│   ├── rlWeightOptimizer.js      # Q-learning weight optimizer
│   ├── backtestEngine.js         # Walk-forward backtesting
│   └── performanceMonitor.js     # Drift detection & alerts
│
└── tests/
    └── demo.js                   # Test suite
```

---

## 🔧 CONFIGURATION OPTIONS

| Variable | Default | Description |
|----------|---------|-------------|
| `DERIV_API_TOKEN` | *required* | Your Deriv API token |
| `DERIV_APP_ID` | 1089 | Deriv app ID (use 1089 for public) |
| `MAX_CONCURRENT_TRADES` | 3 | Maximum open positions |
| `DAILY_LOSS_LIMIT` | 0.05 | Daily loss limit (5% of capital) |
| `TRADE_COOLDOWN_MS` | 60000 | Cooldown between trades (ms) |
| `MIN_CONFIDENCE` | 4.0 | Minimum confidence to trade |
| `RL_LEARNING_RATE` | 0.02 | RL learning rate |
| `RL_DISCOUNT` | 0.95 | Future reward discount |
| `RL_EPSILON` | 0.1 | Exploration rate |
| `RL_DECAY` | 0.995 | Epsilon decay per step |

---

## 🛡️ RISK MANAGEMENT FEATURES

### Circuit Breakers
- **3 consecutive losses** → 1 hour trading pause
- **Daily loss limit** (5%) → Stop trading for the day
- **Max concurrent trades** (3) → Prevent overexposure

### Position Sizing
- **1% risk per trade** by default
- Kelly-inspired sizing with uncertainty penalty
- Configurable min/max position limits

### Confidence Thresholds
- Never trade below confidence score of 4.0
- Dynamic thresholds based on regime
- Bayesian calibration of confidence scores

---

## 📊 WHAT IT TRADES

The bot automatically subscribes to **all Deriv synthetic assets**:

- Volatility Indices (10, 25, 50, 75, 100)
- Crash/Boom indices
- Step Index
- Range Break indices
- All other synthetic indices available on Deriv

---

## 🧠 ADAPTIVE LEARNING

### Three Layers of Adaptation

1. **Signal Weights** → Adjust per market regime via RL
2. **Confidence Thresholds** → Adapt to uncertainty levels
3. **Position Sizing** → Scale with edge quality

### Learning Loop

```
Trade Executed → Outcome Known → RL Update → Weight Adjustment → Better Trades
```

The Q-learning optimizer continuously improves signal weights based on:
- Market regime (volatility + trend)
- Recent win rate
- Confidence calibration
- Risk-adjusted returns

---

## 📈 MONITORING

### Real-time Stats (every 5 minutes)

```
📊 STATUS UPDATE:
   Trading: ✅
   Paused: ▶️
   Open Positions: 2
   Balance: $1250.00
   Daily PnL: $+45.30
   Total Trades: 23
   Win Rate: 65.2%
   Consecutive Losses: 0
```

### Performance Alerts

The system monitors for:
- **Win rate drop** > 15% from baseline
- **Sharpe ratio decline** below 0.5
- **Confidence correlation decay** < 0.1

When detected, it can auto-recalibrate or alert you.

---

## 🎯 TRADING STRATEGY

### Signal Stack
- **RSI** - Mean reversion signals
- **MACD** - Momentum confirmation
- **Bollinger Bands** - Volatility breakouts
- **Trend** - Moving average crossovers
- **Volume** - (when available)

### Regime Detection
- High/Low Volatility
- Uptrend/Downtrend/Range
- Adaptive weights per regime

### Decision Flow
```
1. Receive tick → Buffer price data
2. Detect regime → Classify market state
3. Calculate signals → Multi-indicator analysis
4. Aggregate with weights → Regime-specific weighting
5. Bayesian confidence → Probability estimation
6. Check thresholds → Confidence + risk limits
7. Execute if all conditions met → CALL or PUT
8. Track outcome → Learn and adapt
```

---

## ⚙️ COMMANDS

### Start Trading
```bash
node index.js
```

### Run Backtest (before going live)
```bash
npm run backtest
```

### Run Demo/Test
```bash
npm run demo
```

---

## 🔐 SECURITY NOTES

1. **Never commit your `.env` file** - it's in `.gitignore`
2. **Use read+trade tokens only** - no admin scope needed
3. **Start with small stakes** - test thoroughly first
4. **Monitor regularly** - don't leave unattended for long periods

---

## 🚨 IMPORTANT DISCLAIMERS

⚠️ **Trading involves substantial risk.** This bot is provided as-is:

- Past performance does not guarantee future results
- Always start with a demo account
- Never risk money you cannot afford to lose
- The bot may experience losses even with positive expectancy
- Market conditions can change rapidly

**Use at your own risk.**

---

## 🛠️ TROUBLESHOOTING

### "Not connected" error
- Check your internet connection
- Verify API token is correct
- Ensure app_id 1089 is valid (or use your own)

### No trades executing
- Check confidence threshold (may be too high)
- Verify minimum ticks buffer (need 100+ ticks)
- Check if circuit breaker is active

### "Daily loss limit reached"
- Bot will auto-pause until next day
- Adjust `DAILY_LOSS_LIMIT` in `.env` if needed
- Review recent trades for issues

---

## 📞 SUPPORT

For Deriv API issues:
- [Deriv API Documentation](https://developers.deriv.com/)
- [Deriv API Support](https://deriv.com/contact)

For bot issues:
- Check logs for detailed error messages
- Review configuration in `.env`
- Ensure all dependencies are installed

---

## 🚀 NEXT STEPS

Want to enhance the bot?

1. **Add more signals** - Order flow, sentiment analysis
2. **Multi-symbol hedging** - Correlation-based risk reduction  
3. **Ensemble models** - Multiple specialized sub-bots
4. **Cloud deployment** - Auto-scaling on AWS/GCP
5. **Telegram alerts** - Real-time notifications

---

**Built with ❤️ for adaptive trading**

*Reinforcement Learning + Bayesian Inference + Risk Management = Probabilistic Edge Harvesting*
