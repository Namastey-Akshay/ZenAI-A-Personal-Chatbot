import os
from datetime import datetime
from flask import Flask, render_template, request, jsonify, redirect, url_for, flash
from flask_sqlalchemy import SQLAlchemy
from flask_login import LoginManager, UserMixin, login_user, login_required, logout_user, current_user
from werkzeug.security import generate_password_hash, check_password_hash
from google import genai
from google.genai import types

app = Flask(__name__)
app.config['SECRET_KEY'] = os.environ.get('FLASK_SECRET_KEY', 'change-this-secret-key-in-production')
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///chatbot.db'
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)
login_manager = LoginManager(app)
login_manager.login_view = 'login'


client = genai.Client(api_key="GEMINI_API_KEY")  # Replace with your actual API key or use environment variables for security

# --- Database Models ---
class User(UserMixin, db.Model):
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    password_hash = db.Column(db.String(200), nullable=False)
    sessions = db.relationship('ChatSession', backref='user', lazy=True, cascade="all, delete-orphan")

class ChatSession(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(120), default="New Chat")
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    messages = db.relationship('Message', backref='session', lazy=True, cascade="all, delete-orphan")

class Message(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    role = db.Column(db.String(20), nullable=False)  # 'user' or 'model'
    content = db.Column(db.Text, nullable=False)
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)
    session_id = db.Column(db.Integer, db.ForeignKey('chat_session.id'), nullable=False)

@login_manager.user_loader
def load_user(user_id):
    return User.query.get(int(user_id))

with app.app_context():
    db.create_all()

# --- Authentication Routes ---
@app.route('/login', methods=['GET', 'POST'])
def login():
    if current_user.is_authenticated:
        return redirect(url_for('index'))
    if request.method == 'POST':
        action = request.form.get('action')
        username = (request.form.get('username') or '').strip()
        password = request.form.get('password') or ''

        if action == 'register':
            if User.query.filter_by(username=username).first():
                flash('Username already exists.', 'error')
            else:
                new_user = User(username=username, password_hash=generate_password_hash(password))
                db.session.add(new_user)
                db.session.commit()
                login_user(new_user)
                return redirect(url_for('index'))
        else:
            user = User.query.filter_by(username=username).first()
            if user and check_password_hash(user.password_hash, password):
                login_user(user)
                return redirect(url_for('index'))
            flash('Invalid username or password.', 'error')
    return render_template('login.html')

@app.route('/logout')
@login_required
def logout():
    logout_user()
    return redirect(url_for('login'))

# --- Chat & History Routes ---
@app.route("/")
@login_required
def index():
    return render_template("index.html", username=current_user.username)

@app.route('/api/sessions', methods=['GET'])
@login_required
def get_sessions():
    sessions = ChatSession.query.filter_by(user_id=current_user.id).order_by(ChatSession.created_at.desc()).all()
    return jsonify([{"id": s.id, "title": s.title} for s in sessions])

@app.route('/api/sessions/<int:session_id>', methods=['GET'])
@login_required
def get_session_messages(session_id):
    session = ChatSession.query.filter_by(id=session_id, user_id=current_user.id).first_or_404()
    messages = Message.query.filter_by(session_id=session.id).order_by(Message.timestamp.asc()).all()
    return jsonify({
        "id": session.id,
        "title": session.title,
        "messages": [{"role": m.role, "content": m.content} for m in messages]
    })

@app.route('/api/sessions/<int:session_id>', methods=['DELETE'])
@login_required
def delete_session(session_id):
    session = ChatSession.query.filter_by(id=session_id, user_id=current_user.id).first_or_404()
    db.session.delete(session)
    db.session.commit()
    return jsonify({"status": "deleted"})

@app.route('/chat', methods=['POST'])
@login_required
def chat_response():
    try:
        user_input = (request.form.get('message') or '').strip()
        session_id_raw = request.form.get('session_id')
        session_id = int(session_id_raw) if session_id_raw and session_id_raw.isdigit() else None
        uploaded_files = [f for f in request.files.getlist('files') if f and f.filename]

        if not user_input and not uploaded_files:
            return jsonify({"error": "Please enter a message or attach a file."}), 400

        fallback_title = user_input or f"Files: {', '.join(f.filename for f in uploaded_files)}"
        if not session_id:
            title = fallback_title[:35] + ("..." if len(fallback_title) > 35 else "")
            session = ChatSession(title=title, user_id=current_user.id)
            db.session.add(session)
            db.session.commit()
            session_id = session.id
        else:
            session = ChatSession.query.filter_by(id=session_id, user_id=current_user.id).first_or_404()

        past_messages = Message.query.filter_by(session_id=session.id).order_by(Message.timestamp.asc()).all()

        contents = [
            types.Content(
                role="user" if m.role == "user" else "model",
                parts=[types.Part.from_text(text=m.content)]
            )
            for m in past_messages
        ]

        current_parts = []
        file_names = []

        for f in uploaded_files:
            raw_bytes = f.read()
            mime_type = f.mimetype or "application/octet-stream"
            current_parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime_type))
            file_names.append(f.filename)

        if user_input:
            current_parts.append(types.Part.from_text(text=user_input))
        elif file_names:
            current_parts.append(types.Part.from_text(text="Analyze the attached file(s)."))

        contents.append(types.Content(role="user", parts=current_parts))

        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction="You are ZenAI, a helpful, clear AI assistant. Use clean Markdown formatting, bullet points, bold text for emphasis, and fenced code blocks with language tags for all code."
            ),
        )
        bot_text = response.text or "No response generated."

        stored_user_content = user_input
        if file_names:
            badge_line = "Attached: " + ", ".join(file_names)
            stored_user_content = f"{badge_line}\n\n{user_input}".strip()

        db.session.add(Message(role='user', content=stored_user_content, session_id=session.id))
        db.session.add(Message(role='model', content=bot_text, session_id=session.id))
        db.session.commit()

        return jsonify({
            "response": bot_text,
            "session_id": session.id,
            "title": session.title
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == "__main__":
    app.run(debug=True)