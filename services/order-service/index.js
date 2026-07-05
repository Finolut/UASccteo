const express = require('express');

const app = express();
const port = 4000;

// State variable to simulate failure (Chaos Engineering)
let isFailing = false;

app.get('/orders', (req, res) => {
    if (isFailing) {
        // Simulate a 500 Error
        return res.status(500).json({ error: 'Internal Server Error (Simulated Chaos)' });
    }
    
    // Normal operation
    res.json({
        orders: [
            { id: 1, item: "Laptop", amount: 1500 },
            { id: 2, item: "Mouse", amount: 50 }
        ],
        status: 'SUCCESS'
    });
});

// Chaos endpoint to toggle failure state
app.post('/chaos/toggle', (req, res) => {
    isFailing = !isFailing;
    console.log(`Chaos Mode: ${isFailing ? 'ON (Failing)' : 'OFF (Healthy)'}`);
    res.json({ message: `Service is now ${isFailing ? 'failing' : 'healthy'}` });
});

app.listen(port, () => {
    console.log(`📦 Order Service running on port ${port}`);
});
