-- Migration: Add seasons support
-- Run this on existing database to add multi-season support

-- Create seasons table
CREATE TABLE IF NOT EXISTS seasons (
    id SERIAL PRIMARY KEY,
    year INTEGER NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert 2025 and 2026 seasons
INSERT INTO seasons (year, name, is_active) VALUES
(2025, '2025 Season', TRUE),
(2026, '2026 Season', FALSE)
ON CONFLICT (year) DO NOTHING;

-- Add season_id column to tournaments if it doesn't exist
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                   WHERE table_name = 'tournaments' AND column_name = 'season_id') THEN
        ALTER TABLE tournaments ADD COLUMN season_id INTEGER REFERENCES seasons(id);
    END IF;
END $$;

-- Update existing tournaments to reference 2025 season
UPDATE tournaments SET season_id = (SELECT id FROM seasons WHERE year = 2025) WHERE season_id IS NULL;

-- Create 2026 tournaments (copy from 2025, except Sentry)
INSERT INTO tournaments (season_id, short_name, full_name, course, purse, sort_order)
SELECT 
    (SELECT id FROM seasons WHERE year = 2026),
    short_name,
    full_name,
    course,
    purse,
    sort_order
FROM tournaments 
WHERE season_id = (SELECT id FROM seasons WHERE year = 2025)
AND short_name != 'Sentry'
ON CONFLICT (season_id, short_name) DO NOTHING;

-- Drop the old unique constraint on short_name if it exists, add new one
DO $$
BEGIN
    -- Drop old constraint if exists
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournaments_short_name_key') THEN
        ALTER TABLE tournaments DROP CONSTRAINT tournaments_short_name_key;
    END IF;
    
    -- Add new unique constraint on (season_id, short_name) if not exists
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tournaments_season_id_short_name_key') THEN
        ALTER TABLE tournaments ADD CONSTRAINT tournaments_season_id_short_name_key UNIQUE (season_id, short_name);
    END IF;
END $$;

-- Update index
DROP INDEX IF EXISTS idx_tournaments_season;
CREATE INDEX IF NOT EXISTS idx_tournaments_season ON tournaments(season_id);


