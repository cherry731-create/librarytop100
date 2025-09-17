const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const app = express();
const PORT = 5001; // 避開 5000 衝突

app.use(cors());
app.use(express.json());

// 連線到 library 資料庫
mongoose.connect('mongodb://127.0.0.1:27017/library')
  .then(() => console.log('✅ MongoDB connected to library DB'))
  .catch(err => console.error('❌ MongoDB connection error:', err));

// 定義 Schema
const bookSchema = new mongoose.Schema({
  year: Number,
  title: String,
  author: String,
  borrowCount: Number,
  category: String
});

// 指定 collection 名稱為 books
const Book = mongoose.model('Book', bookSchema, 'books');

// 測試 API
app.get('/api/books', async (req, res) => {
  try {
    const books = await Book.find().limit(10);
    res.json(books);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});