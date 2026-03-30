// src/deriv/derivClient.js
const WebSocket = require('ws');

class DerivClient {
    constructor(appId = 1089) {
        this.appId = appId;
        this.token = null;
        this.ws = null;
        this.isConnected = false;
        this.accountInfo = {};
        this.balance = 0;
        this.openTrades = [];
        this.availableAssets = [];
        this.priceStreams = new Map(); // symbol -> { callbacks: [], lastPrice: number }
        this.requestId = 0;
        this.pendingRequests = new Map();
    }

    // Login with API token
    async login(token) {
        return new Promise((resolve, reject) => {
            this.token = token;
            this.connect();
            
            const timeout = setTimeout(() => {
                reject(new Error('Login timeout'));
            }, 30000);

            this.once('authorize', (response) => {
                clearTimeout(timeout);
                if (response.error) {
                    reject(new Error(response.error.message));
                } else {
                    this.accountInfo = response.authorize;
                    console.log(`✅ Logged in as: ${response.authorize.email}`);
                    resolve(response.authorize);
                }
            });
            
            this.once('error', (err) => {
                clearTimeout(timeout);
                reject(err);
            });
        });
    }

    // Connect to Deriv WebSocket
    connect() {
        return new Promise((resolve, reject) => {
            const wsUrl = `wss://ws.binaryws.com/websockets/v3?app_id=${this.appId}`;
            this.ws = new WebSocket(wsUrl);

            this.ws.on('open', () => {
                this.isConnected = true;
                console.log('✅ Connected to Deriv API');
                
                // Authorize if token is set
                if (this.token) {
                    this.send({ authorize: this.token });
                }
                resolve();
            });

            this.ws.on('message', (data) => {
                const response = JSON.parse(data.toString());
                this.handleResponse(response);
            });

            this.ws.on('close', () => {
                this.isConnected = false;
                console.log('⚠️  Disconnected from Deriv API');
                // Auto-reconnect after 5 seconds
                setTimeout(() => this.connect(), 5000);
            });

            this.ws.on('error', (err) => {
                console.error('WebSocket error:', err);
                this.emit('error', err);
            });
        });
    }

    // Send request to Deriv API
    send(request) {
        return new Promise((resolve, reject) => {
            if (!this.isConnected) {
                reject(new Error('Not connected'));
                return;
            }

            const reqId = ++this.requestId;
            const fullRequest = { ...request, req_id: reqId };
            
            this.pendingRequests.set(reqId, { resolve, reject, timestamp: Date.now() });
            
            this.ws.send(JSON.stringify(fullRequest));

            // Timeout after 30 seconds
            setTimeout(() => {
                if (this.pendingRequests.has(reqId)) {
                    this.pendingRequests.delete(reqId);
                    reject(new Error('Request timeout'));
                }
            }, 30000);
        });
    }

    // Handle incoming responses
    handleResponse(response) {
        const { req_id, msg_type, error } = response;

        // Handle subscription streams (tick, proposal_open_contract, etc.)
        if (msg_type === 'tick') {
            this.handleTick(response.tick);
            return;
        }

        if (msg_type === 'proposal_open_contract') {
            this.handleOpenContractUpdate(response.proposal_open_contract);
            return;
        }

        // Handle pending requests
        if (req_id && this.pendingRequests.has(req_id)) {
            const pending = this.pendingRequests.get(req_id);
            this.pendingRequests.delete(req_id);

            if (error) {
                pending.reject(new Error(error.message));
            } else {
                pending.resolve(response);
            }
        }

        // Handle async events
        if (msg_type === 'authorize') {
            this.emit('authorize', response);
            // Fetch balance and open trades after authorization
            this.fetchBalance();
            this.fetchOpenTrades();
            this.fetchAvailableAssets();
        }

        if (msg_type === 'balance') {
            this.balance = response.balance?.balance || 0;
            this.emit('balance', response.balance);
        }

        if (msg_type === 'proposal_open_contract' && response.subscription) {
            this.emit('open_trades', response.proposal_open_contract);
        }
    }

    // Event emitter helpers
    once(event, callback) {
        if (!this._events) this._events = {};
        if (!this._events[event]) this._events[event] = [];
        this._events[event].push({ callback, once: true });
    }

    on(event, callback) {
        if (!this._events) this._events = {};
        if (!this._events[event]) this._events[event] = [];
        this._events[event].push({ callback, once: false });
    }

    emit(event, data) {
        if (!this._events || !this._events[event]) return;
        
        this._events[event] = this._events[event].filter(handler => {
            handler.callback(data);
            return !handler.once;
        });
    }

    // Fetch account balance
    async fetchBalance() {
        try {
            const response = await this.send({ balance: 1, subscribe: 1 });
            this.balance = response.balance?.balance || 0;
            console.log(`💰 Balance: ${response.balance?.balance} ${response.balance?.currency}`);
            return response.balance;
        } catch (err) {
            console.error('Error fetching balance:', err);
            throw err;
        }
    }

    // Fetch open trades
    async fetchOpenTrades() {
        try {
            const response = await this.send({ proposal_open_contract: 1, subscribe: 1 });
            return response;
        } catch (err) {
            console.error('Error fetching open trades:', err);
            throw err;
        }
    }

    handleOpenContractUpdate(contract) {
        if (contract.is_sold) {
            // Remove from open trades
            this.openTrades = this.openTrades.filter(t => t.contract_id !== contract.contract_id);
            this.emit('trade_closed', contract);
        } else {
            // Update or add to open trades
            const existing = this.openTrades.find(t => t.contract_id === contract.contract_id);
            if (existing) {
                Object.assign(existing, contract);
            } else {
                this.openTrades.push(contract);
            }
            this.emit('trade_update', contract);
        }
    }

    // Fetch available synthetic assets
    async fetchAvailableAssets() {
        try {
            const response = await this.send({ active_symbols: 'brief', product_type: 'basic' });
            this.availableAssets = response.active_symbols || [];
            
            // Filter for synthetic indices
            const synthetics = this.availableAssets.filter(
                s => s.market === 'synthetic_index' || s.symbol.includes('R_') || s.symbol.includes('1HZ')
            );
            
            console.log(`📊 Found ${synthetics.length} synthetic assets`);
            return synthetics;
        } catch (err) {
            console.error('Error fetching assets:', err);
            throw err;
        }
    }

    // Subscribe to real-time ticks for an asset
    subscribeTicks(symbol, callback) {
        if (!this.priceStreams.has(symbol)) {
            this.priceStreams.set(symbol, { callbacks: [], lastPrice: null });
        }
        
        const stream = this.priceStreams.get(symbol);
        stream.callbacks.push(callback);

        this.send({
            ticks: symbol,
            subscribe: 1
        }).catch(err => console.error(`Error subscribing to ${symbol}:`, err));

        return () => this.unsubscribeTicks(symbol, callback);
    }

    unsubscribeTicks(symbol, callback) {
        const stream = this.priceStreams.get(symbol);
        if (!stream) return;

        stream.callbacks = stream.callbacks.filter(cb => cb !== callback);
        
        if (stream.callbacks.length === 0) {
            this.send({ forget_all: 'ticks' });
            this.priceStreams.delete(symbol);
        }
    }

    handleTick(tick) {
        const symbol = tick.symbol;
        const price = tick.quote;
        
        if (this.priceStreams.has(symbol)) {
            const stream = this.priceStreams.get(symbol);
            stream.lastPrice = price;
            stream.callbacks.forEach(cb => cb(tick));
        }
        
        this.emit('tick', tick);
    }

    // Execute a trade (BUY/SELL)
    async executeTrade(params) {
        const {
            symbol,
            amount,
            direction, // 'CALL' or 'PUT'
            duration,
            durationUnit = 'm', // 's', 'm', 'h'
            currency = 'USD'
        } = params;

        try {
            // First get a proposal
            const proposal = await this.send({
                proposal: 1,
                amount,
                basis: 'stake',
                contract_type: direction === 'CALL' ? 'CALL' : 'PUT',
                currency,
                duration,
                duration_unit: durationUnit,
                symbol,
                limit_order: {
                    stop_loss: amount * 2, // 2x stake stop loss
                    take_profit: amount * 1.5 // 1.5x stake take profit
                }
            });

            if (proposal.error) {
                throw new Error(proposal.error.message);
            }

            const proposalId = proposal.proposal.id;

            // Buy the contract
            const buyResponse = await this.send({
                buy: proposalId,
                price: proposal.proposal.ask_price
            });

            if (buyResponse.error) {
                throw new Error(buyResponse.error.message);
            }

            console.log(`✅ Trade executed: ${direction} ${symbol} - Contract ID: ${buyResponse.buy.contract_id}`);
            
            this.emit('trade_executed', buyResponse.buy);
            return buyResponse.buy;

        } catch (err) {
            console.error('Error executing trade:', err);
            this.emit('trade_error', err);
            throw err;
        }
    }

    // Close a specific trade (sell before expiry)
    async closeTrade(contractId) {
        try {
            const response = await this.send({
                sell: contractId
            });

            if (response.error) {
                throw new Error(response.error.message);
            }

            console.log(`✅ Trade closed: ${contractId}`);
            return response.sell;
        } catch (err) {
            console.error('Error closing trade:', err);
            throw err;
        }
    }

    // Get current price for a symbol
    getPrice(symbol) {
        const stream = this.priceStreams.get(symbol);
        return stream ? stream.lastPrice : null;
    }

    // Disconnect from API
    disconnect() {
        if (this.ws) {
            this.ws.close();
            this.isConnected = false;
        }
    }
}

module.exports = DerivClient;
