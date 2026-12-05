// Entry point: connects to MongoDB and starts the server. The app itself
// (middleware, routes, serving the built frontend) is in app.js.
const mongoose = require('mongoose');
require('dotenv').config();
const { createApp } = require('./app');

const port = process.env.PORT || 6666;

mongoose
    .connect(process.env.MONGODB_URL)
    .then(() => {
        console.log('Database connected');
    })
    .catch((err) => {
        console.log(err);
    });

createApp().listen(port, () => {
    console.log(`Server is running on port ${port}`);
});
