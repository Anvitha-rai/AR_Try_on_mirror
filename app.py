
# =================================================================
#  app.py  —  Flask Backend for AR Virtual Try-On Mirror
#
#  Stack  : Flask + MySQL (via mysql-connector-python)
#  Tables : tryon_sessions, saved_photos
#
#  Routes :
#   GET    /                     → serve index.html
#   GET    /<file>               → serve static files
#   POST   /save-photo           → save PNG + insert DB record
#   GET    /history              → all try-on sessions from DB
#   GET    /photos               → list saved photos from DB
#   GET    /photos/<filename>    → serve the image file
#   DELETE /photos/<filename>    → delete file + DB record
#   GET    /stats                → summary stats from DB
# =================================================================

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import mysql.connector
import os, base64
from datetime import datetime

# ── App Setup ─────────────────────────────────────────────────
app = Flask(__name__, static_folder='static')
CORS(app)

PHOTOS_DIR = os.path.join(os.path.dirname(__file__), 'saved_photos')
os.makedirs(PHOTOS_DIR, exist_ok=True)

# ── MySQL Config  (update with your credentials) ──────────────
DB_CONFIG = {
    'host':     'localhost',
    'port':     3306,
    'user':     'root',          # ← change to your MySQL user
    'password': '',  # ← change to your MySQL password
    'database': 'ar_tryon_db'
}

# ── DB Connection Helper ──────────────────────────────────────
def get_db():
    return mysql.connector.connect(**DB_CONFIG)

# ── Create Tables on Startup ──────────────────────────────────
def init_db():
    conn   = get_db()
    cursor = conn.cursor()

    # Sessions table — one row per try-on session
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS tryon_sessions (
            id          INT AUTO_INCREMENT PRIMARY KEY,
            glasses     VARCHAR(50)  DEFAULT 'none',
            mask        VARCHAR(50)  DEFAULT 'none',
            lighting    VARCHAR(50)  DEFAULT 'none',
            particles   VARCHAR(50)  DEFAULT 'none',
            created_at  DATETIME     DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # Photos table — one row per captured photo
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS saved_photos (
            id          INT AUTO_INCREMENT PRIMARY KEY,
            filename    VARCHAR(255) NOT NULL,
            glasses     VARCHAR(50)  DEFAULT 'none',
            mask        VARCHAR(50)  DEFAULT 'none',
            lighting    VARCHAR(50)  DEFAULT 'none',
            particles   VARCHAR(50)  DEFAULT 'none',
            file_size   INT          DEFAULT 0,
            saved_at    DATETIME     DEFAULT CURRENT_TIMESTAMP
        )
    """)

    conn.commit()
    cursor.close()
    conn.close()
    print('[DB] Tables ready ✅')


# =================================================================
#  FRONTEND — serve static files
# =================================================================
@app.route('/')
def index():
    return send_from_directory('static', 'index.html')

@app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('static', filename)


# =================================================================
#  POST /save-photo
#  Body: { image, glasses, mask, lighting, particles }
#  → Saves PNG file + inserts record in saved_photos table
# =================================================================
@app.route('/save-photo', methods=['POST'])
def save_photo():
    try:
        data      = request.get_json(force=True)
        b64       = data.get('image',     '')
        glasses   = data.get('glasses',   'none')
        mask      = data.get('mask',      'none')
        lighting  = data.get('lighting',  'none')
        particles = data.get('particles', 'none')

        # Strip data-URL header  e.g. "data:image/png;base64,..."
        if ',' in b64:
            b64 = b64.split(',', 1)[1]

        # Save file
        ts       = datetime.now().strftime('%Y%m%d_%H%M%S_%f')
        filename = f'tryon_{ts}.png'
        filepath = os.path.join(PHOTOS_DIR, filename)
        img_bytes = base64.b64decode(b64)

        with open(filepath, 'wb') as f:
            f.write(img_bytes)

        # Insert into saved_photos
        conn   = get_db()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO saved_photos (filename, glasses, mask, lighting, particles, file_size)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (filename, glasses, mask, lighting, particles, len(img_bytes)))
        conn.commit()
        cursor.close()
        conn.close()

        print(f'[✅] Photo saved → {filename}')
        return jsonify({'success': True, 'filename': filename}), 200

    except Exception as e:
        print(f'[❌] save-photo: {e}')
        return jsonify({'success': False, 'error': str(e)}), 500


# =================================================================
#  POST /log-session
#  Body: { glasses, mask, lighting, particles }
#  → Logs a try-on session (called when accessories change)
# =================================================================
@app.route('/log-session', methods=['POST'])
def log_session():
    try:
        data      = request.get_json(force=True)
        glasses   = data.get('glasses',   'none')
        mask      = data.get('mask',      'none')
        lighting  = data.get('lighting',  'none')
        particles = data.get('particles', 'none')

        conn   = get_db()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO tryon_sessions (glasses, mask, lighting, particles)
            VALUES (%s, %s, %s, %s)
        """, (glasses, mask, lighting, particles))
        conn.commit()
        cursor.close()
        conn.close()

        return jsonify({'success': True}), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


# =================================================================
#  GET /history  →  all try-on sessions
# =================================================================
@app.route('/history', methods=['GET'])
def get_history():
    try:
        conn   = get_db()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM tryon_sessions ORDER BY created_at DESC")
        rows = cursor.fetchall()
        # Convert datetime to string for JSON
        for r in rows:
            r['created_at'] = r['created_at'].isoformat()
        cursor.close()
        conn.close()
        return jsonify({'success': True, 'history': rows}), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


# =================================================================
#  GET /photos  →  all saved photos from DB
# =================================================================
@app.route('/photos', methods=['GET'])
def list_photos():
    try:
        conn   = get_db()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT * FROM saved_photos ORDER BY saved_at DESC")
        rows = cursor.fetchall()
        for r in rows:
            r['saved_at'] = r['saved_at'].isoformat()
        cursor.close()
        conn.close()
        return jsonify({'success': True, 'photos': rows}), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


# =================================================================
#  GET /photos/<filename>  →  serve the actual image
# =================================================================
@app.route('/photos/<filename>', methods=['GET'])
def get_photo(filename):
    return send_from_directory(PHOTOS_DIR, filename)


# =================================================================
#  DELETE /photos/<filename>  →  delete file + DB record
# =================================================================
@app.route('/photos/<filename>', methods=['DELETE'])
def delete_photo(filename):
    try:
        filepath = os.path.join(PHOTOS_DIR, filename)
        if os.path.exists(filepath):
            os.remove(filepath)

        conn   = get_db()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM saved_photos WHERE filename = %s", (filename,))
        conn.commit()
        cursor.close()
        conn.close()

        return jsonify({'success': True}), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


# =================================================================
#  GET /stats  →  summary stats from DB
# =================================================================
@app.route('/stats', methods=['GET'])
def get_stats():
    try:
        conn   = get_db()
        cursor = conn.cursor(dictionary=True)

        cursor.execute("SELECT COUNT(*) AS total_sessions FROM tryon_sessions")
        total_sessions = cursor.fetchone()['total_sessions']

        cursor.execute("SELECT COUNT(*) AS total_photos FROM saved_photos")
        total_photos = cursor.fetchone()['total_photos']

        cursor.execute("""
            SELECT glasses, COUNT(*) AS count
            FROM tryon_sessions GROUP BY glasses ORDER BY count DESC LIMIT 1
        """)
        top_glasses = cursor.fetchone()

        cursor.execute("""
            SELECT mask, COUNT(*) AS count
            FROM tryon_sessions GROUP BY mask ORDER BY count DESC LIMIT 1
        """)
        top_mask = cursor.fetchone()

        cursor.close()
        conn.close()

        return jsonify({
            'success':        True,
            'total_sessions': total_sessions,
            'total_photos':   total_photos,
            'top_glasses':    top_glasses,
            'top_mask':       top_mask
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


# =================================================================
# =================================================================
if __name__ == '__main__':
    print('🔄  Connecting to MySQL...')
    try:
        init_db()
    except Exception as e:
        print(f'❌  Database connection failed: {e}')
        print('👉  Make sure XAMPP MySQL is running!')
        exit(1)
    print('🚀  AR Try-On Server  →  http://localhost:5000')
    app.run(debug=True, port=5000)