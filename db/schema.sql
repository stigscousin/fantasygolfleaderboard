-- Miller Lite Shithole Fraternity Tour Database Schema

-- Drop tables if they exist (for clean re-initialization)
DROP TABLE IF EXISTS picks CASCADE;
DROP TABLE IF EXISTS tournament_results CASCADE;
DROP TABLE IF EXISTS bonuses CASCADE;
DROP TABLE IF EXISTS tournaments CASCADE;
DROP TABLE IF EXISTS golfers CASCADE;
DROP TABLE IF EXISTS players CASCADE;
DROP TABLE IF EXISTS seasons CASCADE;

-- Seasons
CREATE TABLE seasons (
    id SERIAL PRIMARY KEY,
    year INTEGER NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert default seasons
INSERT INTO seasons (year, name, is_active) VALUES
(2025, '2025 Season', TRUE),
(2026, '2026 Season', FALSE);

-- Fantasy league participants
CREATE TABLE players (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    city VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Professional golfers
CREATE TABLE golfers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tournament schedule
CREATE TABLE tournaments (
    id SERIAL PRIMARY KEY,
    season_id INTEGER REFERENCES seasons(id) ON DELETE CASCADE,
    short_name VARCHAR(50) NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    course VARCHAR(200),
    start_date DATE,
    end_date DATE,
    date_range VARCHAR(50),
    purse BIGINT,
    sort_order INTEGER,
    start_time TIMESTAMP WITH TIME ZONE, -- First tee time (7am PT), picks hidden until this time
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(season_id, short_name)
);

-- Actual PGA Tour results for each tournament
CREATE TABLE tournament_results (
    id SERIAL PRIMARY KEY,
    tournament_id INTEGER REFERENCES tournaments(id) ON DELETE CASCADE,
    golfer_id INTEGER REFERENCES golfers(id) ON DELETE CASCADE,
    position VARCHAR(10),
    position_numeric INTEGER,
    score VARCHAR(10),
    round1 VARCHAR(5),
    round2 VARCHAR(5),
    round3 VARCHAR(5),
    round4 VARCHAR(5),
    total VARCHAR(10),
    earnings BIGINT DEFAULT 0,
    fedex_pts INTEGER DEFAULT 0,
    made_cut BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tournament_id, golfer_id)
);

-- Fantasy player picks for each tournament
CREATE TABLE picks (
    id SERIAL PRIMARY KEY,
    player_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
    tournament_id INTEGER REFERENCES tournaments(id) ON DELETE CASCADE,
    golfer_id INTEGER REFERENCES golfers(id) ON DELETE CASCADE,
    earnings BIGINT DEFAULT 0,
    bonus BIGINT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(player_id, tournament_id)
);

-- Bonus tier configuration
CREATE TABLE bonuses (
    id SERIAL PRIMARY KEY,
    min_position INTEGER NOT NULL,
    max_position INTEGER NOT NULL,
    bonus_amount BIGINT NOT NULL,
    description VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert default bonus tiers (based on observed data patterns)
INSERT INTO bonuses (min_position, max_position, bonus_amount, description) VALUES
(1, 1, 3000000, 'Win'),
(2, 2, 2000000, '2nd Place'),
(3, 5, 1500000, 'Top 5'),
(6, 10, 1000000, 'Top 10'),
(11, 25, 500000, 'Top 25');

-- Indexes for performance
CREATE INDEX idx_tournament_results_tournament ON tournament_results(tournament_id);
CREATE INDEX idx_tournament_results_golfer ON tournament_results(golfer_id);
CREATE INDEX idx_picks_player ON picks(player_id);
CREATE INDEX idx_picks_tournament ON picks(tournament_id);
CREATE INDEX idx_tournaments_season ON tournaments(season_id);

-- View: Standings with calculated totals
CREATE OR REPLACE VIEW standings AS
SELECT 
    p.id as player_id,
    p.name as player_name,
    p.city,
    COALESCE(SUM(pk.earnings), 0) as total_earnings,
    COALESCE(SUM(pk.bonus), 0) as total_bonus,
    COALESCE(SUM(pk.earnings + pk.bonus), 0) as total_winnings,
    COUNT(pk.id) as tournaments_played,
    RANK() OVER (ORDER BY COALESCE(SUM(pk.earnings + pk.bonus), 0) DESC) as rank
FROM players p
LEFT JOIN picks pk ON p.id = pk.player_id
GROUP BY p.id, p.name, p.city
ORDER BY total_winnings DESC;

-- View: Weekly standings breakdown
CREATE OR REPLACE VIEW weekly_standings AS
SELECT 
    p.id as player_id,
    p.name as player_name,
    t.id as tournament_id,
    t.short_name as tournament_name,
    t.sort_order,
    g.name as golfer_picked,
    pk.earnings,
    pk.bonus,
    pk.earnings + pk.bonus as total,
    SUM(pk.earnings + pk.bonus) OVER (
        PARTITION BY p.id 
        ORDER BY t.sort_order
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) as cumulative_total
FROM players p
CROSS JOIN tournaments t
LEFT JOIN picks pk ON p.id = pk.player_id AND t.id = pk.tournament_id
LEFT JOIN golfers g ON pk.golfer_id = g.id
ORDER BY t.sort_order, p.name;

