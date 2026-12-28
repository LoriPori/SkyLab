-- ==========================================================
-- Skylab Database Schema (Cloudflare D1 / SQLite)
-- Suporta Autenticação por Email + Password e Google Sign-In
-- ==========================================================

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,                             -- UUID v4 único
    username TEXT UNIQUE NOT NULL,                   -- ID/Username do utilizador (máx 15 carateres)
    email TEXT UNIQUE NOT NULL,                      -- Email do utilizador (minúsculas)
    password_hash TEXT,                              -- Hash da senha (PBKDF2-SHA256), NULL se conta Google pura
    password_salt TEXT,                              -- Salt criptográfico gerado, NULL se conta Google pura
    google_id TEXT UNIQUE,                           -- ID Google OAuth (sub), NULL se conta Email pura
    auth_provider TEXT NOT NULL DEFAULT 'email',     -- 'email', 'google' ou 'both'
    email_verified INTEGER NOT NULL DEFAULT 0,       -- 1 após confirmação do código ou Google OAuth
    avatar_url TEXT,                                 -- URL do avatar/foto se existir
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,                          -- Token de sessão / bearer token
    user_id TEXT NOT NULL,                           -- ID do utilizador (users.id)
    expires_at TIMESTAMP NOT NULL,                   -- Data/Hora de expiração da sessão
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_prefs (
    user_id TEXT NOT NULL,                           -- ID do utilizador (users.id)
    key TEXT NOT NULL,                               -- nome da preferência: 'favs', 'unit', 'lang', 'place'
    value TEXT NOT NULL,                             -- JSON serializado
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, key),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
-- Índices para buscas ultrarrápidas
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_prefs_user ON user_prefs(user_id);


