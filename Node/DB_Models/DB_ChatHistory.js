const mongoose = require('mongoose');
const Schema = mongoose.Schema;

// The floating "Need help?" chatbot's conversation for a logged-in user
// (APIs/dsservice.js), one document per user. A guest's conversation lives
// in their browser until they log in, then is appended here (POST
// /dsservice/history/claim). Only the newest MAX_MESSAGES are kept.
const MAX_MESSAGES = 100;

const ChatMessageSchema = new Schema({
    Sender: { type: String, enum: ['user', 'bot'], required: true },
    Text: { type: String, required: true },
    CreatedAt: { type: Date, default: Date.now }
}, { _id: false });

const ChatHistorySchema = new Schema({
    Owner: { type: Schema.Types.ObjectId, ref: 'Users', required: true, unique: true },
    Messages: [ChatMessageSchema]
});

const ChatHistory = mongoose.model('ChatHistories', ChatHistorySchema);
ChatHistory.MAX_MESSAGES = MAX_MESSAGES;

module.exports = ChatHistory;
