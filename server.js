// ============================
// Bus Fanpage Backend
// ============================

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ============================
// MongoDB Atlas Connection
// ============================
mongoose.connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
})
.then(() => console.log('Connected to MongoDB Atlas!'))
.catch(err => console.error('MongoDB connection error:', err));

// ============================
// Mongoose Schemas
// ============================
const UserSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true }
});

const PhotoSchema = new mongoose.Schema({
    user: String,
    company: String,
    image: String,
    likes: { type: Number, default: 0 }
});

const MessageSchema = new mongoose.Schema({
    user: String,
    company: String,
    message: String,
    timestamp: { type: Date, default: Date.now }
});

const User = mongoose.model('User', UserSchema);
const Photo = mongoose.model('Photo', PhotoSchema);
const Message = mongoose.model('Message', MessageSchema);

// ============================
// File Upload Config (Multer)
// ============================
const storage = multer.diskStorage({
    destination: './uploads/',
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

// ============================
// Routes
// ============================

// --- User Registration ---
app.post('/register', async (req, res) => {
    try {
        const hashed = await bcrypt.hash(req.body.password, 10);
        const user = new User({ username: req.body.username, password: hashed });
        await user.save();
        res.json({ message: 'User registered!' });
    } catch(err) {
        res.status(400).json({ error: 'Username already exists or invalid data.' });
    }
});

// --- User Login ---
app.post('/login', async (req, res) => {
    try {
        const user = await User.findOne({ username: req.body.username });
        if (!user) return res.status(400).json({ error: 'User not found' });

        const valid = await bcrypt.compare(req.body.password, user.password);
        if (!valid) return res.status(400).json({ error: 'Invalid password' });

        const token = jwt.sign({ username: user.username }, 'secretkey');
        res.json({ token });
    } catch(err) {
        res.status(500).json({ error: 'Login failed' });
    }
});

// --- Upload Photo ---
app.post('/upload', upload.single('photo'), async (req, res) => {
    try {
        const { username, company } = req.body;
        const photo = new Photo({ user: username, company, image: req.file.filename });
        await photo.save();
        io.emit('new-photo', photo); // broadcast to all clients
        res.json({ message: 'Photo uploaded!' });
    } catch(err) {
        res.status(500).json({ error: 'Photo upload failed' });
    }
});

// --- Get All Photos ---
app.get('/photos', async (req, res) => {
    const photos = await Photo.find();
    res.json(photos);
});

// --- Like a Photo ---
app.post('/like/:id', async (req, res) => {
    try {
        const photo = await Photo.findById(req.params.id);
        if (!photo) return res.status(404).json({ error: 'Photo not found' });

        photo.likes += 1;
        await photo.save();
        io.emit('like-photo', { id: photo._id, likes: photo.likes });
        res.json({ likes: photo.likes });
    } catch(err) {
        res.status(500).json({ error: 'Like failed' });
    }
});

// ============================
// Real-Time Chat (Socket.io)
// ============================
io.on('connection', (socket) => {
    console.log('A user connected');

    // Join company room
    socket.on('join-company', (company) => {
        socket.join(company);
    });

    // Send message
    socket.on('send-message', async ({ user, company, message }) => {
        const msg = new Message({ user, company, message });
        await msg.save();
        io.to(company).emit('receive-message', msg);
    });

    socket.on('disconnect', () => console.log('User disconnected'));
});

// ============================
// Start Server
// ============================
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
