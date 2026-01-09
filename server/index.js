import 'dotenv/config';
import express from 'express';
import pg from 'pg';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { Pool } = pg;

const app = express();
const PORT = process.env.PORT || 3000;

// Database connection - supports both Supabase pooler and local PostgreSQL
let pool;
if (process.env.SUPABASE_POOLER_URL) {
  const url = new URL(process.env.SUPABASE_POOLER_URL);
  pool = new Pool({
    host: url.hostname,
    port: parseInt(url.port),
    database: url.pathname.slice(1),
    user: url.username,
    password: decodeURIComponent(url.password),
    ssl: { rejectUnauthorized: false }
  });
  console.log('Using Supabase database');
} else {
  pool = new Pool({
    host: process.env.PGHOST || 'localhost',
    port: process.env.PGPORT || 5432,
    user: process.env.PGUSER || process.env.USER || 'postgres',
    password: process.env.PGPASSWORD || '',
    database: 'millerlite'
  });
  console.log('Using local database');
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Supabase admin client for auth verification
const supabaseAdmin = createClient(
  process.env.SUPABASE_PROJECT_URL,
  process.env.SUPABASE_SECRET_KEY
);

// Auth middleware - extracts user from JWT
const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }
  
  const token = authHeader.split(' ')[1];
  try {
    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
    if (error) throw error;
    req.user = user;
  } catch (error) {
    req.user = null;
  }
  next();
};

// Require auth middleware
const requireAuth = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

// ============ CONFIG ENDPOINT ============

app.get('/api/config', (req, res) => {
  res.json({
    supabaseUrl: process.env.SUPABASE_PROJECT_URL,
    supabaseAnonKey: process.env.SUPABASE_API_KEY
  });
});

// ============ AUTH ENDPOINTS ============

// Register new player
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, name, city } = req.body;
    
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Email, password, and name are required' });
    }
    
    // Check if email already exists
    const existingPlayer = await pool.query('SELECT id FROM players WHERE email = $1', [email]);
    if (existingPlayer.rows.length > 0) {
      return res.status(400).json({ error: 'An account with this email already exists' });
    }
    
    // Create Supabase auth user
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true // Auto-confirm for simplicity
    });
    
    if (authError) {
      console.error('Supabase auth error:', authError);
      return res.status(400).json({ error: authError.message });
    }
    
    // Create player in database linked to auth user
    const playerResult = await pool.query(
      'INSERT INTO players (name, city, email, auth_user_id) VALUES ($1, $2, $3, $4) RETURNING *',
      [name, city || null, email, authData.user.id]
    );
    
    // Add player to 2026 season
    await pool.query(
      'INSERT INTO season_players (season_year, player_id) VALUES (2026, $1)',
      [playerResult.rows[0].id]
    );
    
    res.json({ 
      success: true, 
      message: 'Account created! You can now sign in.',
      player: playerResult.rows[0]
    });
  } catch (error) {
    console.error('Error registering user:', error);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

// Login with password
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    
    // Sign in with Supabase
    const { data, error } = await supabaseAdmin.auth.signInWithPassword({
      email,
      password
    });
    
    if (error) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    
    // Find associated player
    const playerResult = await pool.query(
      'SELECT * FROM players WHERE auth_user_id = $1 OR email = $2',
      [data.user.id, email]
    );
    
    res.json({
      success: true,
      session: data.session,
      player: playerResult.rows[0] || null
    });
  } catch (error) {
    console.error('Error logging in:', error);
    res.status(500).json({ error: 'Failed to log in' });
  }
});

// Send magic link
app.post('/api/auth/magic-link', async (req, res) => {
  try {
    const { email } = req.body;
    
    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }
    
    // Check if player exists with this email
    const playerResult = await pool.query('SELECT id FROM players WHERE email = $1', [email]);
    if (playerResult.rows.length === 0) {
      return res.status(404).json({ error: 'No account found with this email. Please sign up first.' });
    }
    
    // Send magic link via Supabase
    const { error } = await supabaseAdmin.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${req.protocol}://${req.get('host')}`
      }
    });
    
    if (error) {
      console.error('Magic link error:', error);
      return res.status(400).json({ error: error.message });
    }
    
    res.json({ success: true, message: 'Check your email for a login link!' });
  } catch (error) {
    console.error('Error sending magic link:', error);
    res.status(500).json({ error: 'Failed to send magic link' });
  }
});

// Get current user's player profile
app.get('/api/me', authMiddleware, async (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  
  try {
    // Find player by auth_user_id or email
    let result = await pool.query(
      'SELECT * FROM players WHERE auth_user_id = $1',
      [req.user.id]
    );
    
    // If not found by auth_user_id, try by email and link
    if (result.rows.length === 0 && req.user.email) {
      result = await pool.query(
        'SELECT * FROM players WHERE email = $1',
        [req.user.email]
      );
      
      // Link the player to this auth user
      if (result.rows.length > 0) {
        await pool.query(
          'UPDATE players SET auth_user_id = $1 WHERE id = $2',
          [req.user.id, result.rows[0].id]
        );
      }
    }
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found. Contact admin to link your account.' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching current user:', error);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// Get my picks for the season
app.get('/api/my-picks', authMiddleware, requireAuth, async (req, res) => {
  try {
    // Get player
    const playerResult = await pool.query(
      'SELECT * FROM players WHERE auth_user_id = $1',
      [req.user.id]
    );
    if (playerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found' });
    }
    const player = playerResult.rows[0];
    
    const seasonId = await getSeasonId(req);
    const now = new Date();
    
    // Get tournaments for this season with picks and results
    const tournamentsResult = await pool.query(`
      SELECT 
        t.*, 
        p.golfer_id as current_pick_id, 
        g.name as current_pick,
        p.earnings as pick_earnings,
        p.bonus as pick_bonus,
        tr.position,
        tr.position_numeric,
        tr.made_cut
      FROM tournaments t
      LEFT JOIN picks p ON t.id = p.tournament_id AND p.player_id = $1
      LEFT JOIN golfers g ON p.golfer_id = g.id
      LEFT JOIN tournament_results tr ON tr.tournament_id = t.id AND tr.golfer_id = p.golfer_id
      WHERE t.season_id = $2
      ORDER BY t.sort_order
    `, [player.id, seasonId]);
    
    // Find the next tournament that hasn't started yet (open for picks)
    const tournaments = tournamentsResult.rows.map(t => ({
      ...t,
      purse: Number(t.purse),
      is_locked: t.start_time && new Date(t.start_time) <= now,
      has_started: t.start_time && new Date(t.start_time) <= now,
      pick_earnings: Number(t.pick_earnings || 0),
      pick_bonus: Number(t.pick_bonus || 0),
      field: []
    }));
    
    // Find the next open tournament
    const nextOpenTournament = tournaments.find(t => !t.is_locked);
    
    // Get all golfers as the field for now
    const golfersResult = await pool.query('SELECT id, name FROM golfers ORDER BY name');
    
    // Only include field for the next open tournament
    if (nextOpenTournament) {
      nextOpenTournament.field = golfersResult.rows;
    }
    
    res.json({ player, tournaments, nextOpen: nextOpenTournament || null });
  } catch (error) {
    console.error('Error fetching picks:', error);
    res.status(500).json({ error: 'Failed to fetch picks' });
  }
});

// Submit a pick
app.post('/api/my-picks', authMiddleware, requireAuth, async (req, res) => {
  try {
    const { tournament_id, golfer_id } = req.body;
    
    // Get player
    const playerResult = await pool.query(
      'SELECT * FROM players WHERE auth_user_id = $1',
      [req.user.id]
    );
    if (playerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found' });
    }
    const player = playerResult.rows[0];
    
    // Verify tournament exists and is from 2026 season (can only make picks for current season)
    const tournamentResult = await pool.query(`
      SELECT t.*, s.year 
      FROM tournaments t 
      JOIN seasons s ON t.season_id = s.id 
      WHERE t.id = $1
    `, [tournament_id]);
    
    if (tournamentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }
    
    const tournament = tournamentResult.rows[0];
    
    // Only allow picks for 2026+ seasons (historical data is read-only)
    if (tournament.year < 2026) {
      return res.status(403).json({ error: 'Cannot modify picks for past seasons' });
    }
    
    // TODO: Check if tournament is still open for picks (deadline logic)
    
    // Upsert the pick
    await pool.query(`
      INSERT INTO picks (player_id, tournament_id, golfer_id, earnings, bonus)
      VALUES ($1, $2, $3, 0, 0)
      ON CONFLICT (player_id, tournament_id) 
      DO UPDATE SET golfer_id = $3
    `, [player.id, tournament_id, golfer_id]);
    
    res.json({ success: true });
  } catch (error) {
    console.error('Error submitting pick:', error);
    res.status(500).json({ error: 'Failed to submit pick' });
  }
});

// ============ HELPERS ============

// Helper to shorten tournament names globally
const shortenTournamentName = (name) => {
  if (name === 'Waste Management') return 'Waste Mgmt';
  return name;
};

// Helper to get season ID from query param or active season
const getSeasonId = async (req) => {
  const { season } = req.query;
  if (season) {
    const result = await pool.query('SELECT id FROM seasons WHERE year = $1', [season]);
    return result.rows[0]?.id;
  }
  // Default to active season
  const result = await pool.query('SELECT id FROM seasons WHERE is_active = TRUE');
  return result.rows[0]?.id;
};

// Helper to get season year from query param or active season
const getSeasonYear = async (req) => {
  const { season } = req.query;
  if (season) {
    return parseInt(season);
  }
  // Default to active season
  const result = await pool.query('SELECT year FROM seasons WHERE is_active = TRUE');
  return result.rows[0]?.year;
};

// ============ API ROUTES ============

// Get all seasons
app.get('/api/seasons', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM seasons ORDER BY year DESC');
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching seasons:', error);
    res.status(500).json({ error: 'Failed to fetch seasons' });
  }
});

// Get active season
app.get('/api/seasons/active', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM seasons WHERE is_active = TRUE');
    res.json(result.rows[0] || null);
  } catch (error) {
    console.error('Error fetching active season:', error);
    res.status(500).json({ error: 'Failed to fetch active season' });
  }
});

// Get overall standings
app.get('/api/standings', async (req, res) => {
  try {
    const seasonId = await getSeasonId(req);
    const seasonYear = await getSeasonYear(req);
    
    // Get the most recent tournament for this season
    const lastTournamentResult = await pool.query(`
      SELECT id FROM tournaments WHERE season_id = $1 ORDER BY sort_order DESC LIMIT 1
    `, [seasonId]);
    const lastTournamentId = lastTournamentResult.rows[0]?.id;
    
    // Note: earnings already includes bonus, so total_winnings = earnings
    // base_earnings = earnings - bonus (the prize money without bonus)
    // Filter players by season_players table
    const result = await pool.query(`
      SELECT 
        p.id,
        p.name,
        p.city,
        COALESCE(SUM(pk.earnings - pk.bonus), 0)::bigint as total_earnings,
        COALESCE(SUM(pk.bonus), 0)::bigint as total_bonus,
        COALESCE(SUM(pk.earnings), 0)::bigint as total_winnings,
        COUNT(pk.id)::int as tournaments_played
      FROM players p
      JOIN season_players sp ON p.id = sp.player_id AND sp.season_year = $2
      LEFT JOIN (
        SELECT pk.* FROM picks pk
        JOIN tournaments t ON pk.tournament_id = t.id
        WHERE t.season_id = $1
      ) pk ON p.id = pk.player_id
      GROUP BY p.id, p.name, p.city
      ORDER BY total_winnings DESC, p.name ASC
    `, [seasonId, seasonYear]);
    
    // Build standings with ranks
    const standings = result.rows.map((row, idx) => ({
      ...row,
      rank: idx + 1,
      total_earnings: Number(row.total_earnings),
      total_bonus: Number(row.total_bonus),
      total_winnings: Number(row.total_winnings),
      position_change: 0
    }));
    
    // Only calculate position changes if there are tournaments with results
    if (lastTournamentId) {
      // Get standings without the last tournament (previous week standings)
      const prevResult = await pool.query(`
        SELECT 
          p.id,
          COALESCE(SUM(pk.earnings), 0)::bigint as prev_total
        FROM players p
        JOIN season_players sp ON p.id = sp.player_id AND sp.season_year = $3
        LEFT JOIN (
          SELECT pk.* FROM picks pk
          JOIN tournaments t ON pk.tournament_id = t.id
          WHERE t.season_id = $2 AND pk.tournament_id != $1
        ) pk ON p.id = pk.player_id
        GROUP BY p.id
        ORDER BY prev_total DESC, p.name ASC
      `, [lastTournamentId, seasonId, seasonYear]);
      
      // Build previous rank lookup
      const prevRanks = {};
      prevResult.rows.forEach((row, idx) => {
        prevRanks[row.id] = idx + 1;
      });
      
      // Calculate position changes
      standings.forEach(s => {
        const previousRank = prevRanks[s.id] || s.rank;
        s.position_change = previousRank - s.rank; // positive = moved up
      });
    }
    
    // Calculate percentage behind leader
    const leader = standings[0]?.total_winnings || 0;
    standings.forEach(s => {
      if (leader === 0) {
        s.pct_behind = 0; // Everyone tied at 0
      } else {
        s.pct_behind = s.rank === 1 ? 0 : ((s.total_winnings - leader) / leader * 100).toFixed(2);
      }
    });
    
    res.json(standings);
  } catch (error) {
    console.error('Error fetching standings:', error);
    res.status(500).json({ error: 'Failed to fetch standings' });
  }
});

// Get all tournaments
app.get('/api/tournaments', async (req, res) => {
  try {
    const seasonId = await getSeasonId(req);
    const result = await pool.query(`
      SELECT 
        t.*,
        COUNT(DISTINCT tr.golfer_id) as participants,
        COALESCE(SUM(tr.earnings), 0)::bigint as total_distributed
      FROM tournaments t
      LEFT JOIN tournament_results tr ON t.id = tr.tournament_id
      WHERE t.season_id = $1
      GROUP BY t.id
      ORDER BY t.sort_order
    `, [seasonId]);
    res.json(result.rows.map(r => ({
      ...r,
      purse: Number(r.purse),
      total_distributed: Number(r.total_distributed)
    })));
  } catch (error) {
    console.error('Error fetching tournaments:', error);
    res.status(500).json({ error: 'Failed to fetch tournaments' });
  }
});

// Get tournament results
app.get('/api/tournaments/:id/results', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT 
        tr.*,
        g.name as golfer_name
      FROM tournament_results tr
      JOIN golfers g ON tr.golfer_id = g.id
      WHERE tr.tournament_id = $1
      ORDER BY tr.position_numeric NULLS LAST, tr.position
    `, [id]);
    res.json(result.rows.map(r => ({
      ...r,
      earnings: Number(r.earnings)
    })));
  } catch (error) {
    console.error('Error fetching tournament results:', error);
    res.status(500).json({ error: 'Failed to fetch tournament results' });
  }
});

// Get picks for a tournament
app.get('/api/tournaments/:id/picks', async (req, res) => {
  try {
    const { id } = req.params;
    // Note: earnings already includes bonus
    const result = await pool.query(`
      SELECT 
        pk.*,
        p.name as player_name,
        p.city as player_city,
        g.name as golfer_name,
        tr.position,
        tr.position_numeric,
        tr.made_cut
      FROM picks pk
      JOIN players p ON pk.player_id = p.id
      JOIN golfers g ON pk.golfer_id = g.id
      LEFT JOIN tournament_results tr ON tr.tournament_id = pk.tournament_id AND tr.golfer_id = pk.golfer_id
      WHERE pk.tournament_id = $1
      ORDER BY pk.earnings DESC
    `, [id]);
    res.json(result.rows.map(r => ({
      ...r,
      base_earnings: Number(r.earnings) - Number(r.bonus),
      bonus: Number(r.bonus),
      total: Number(r.earnings)  // earnings already includes bonus
    })));
  } catch (error) {
    console.error('Error fetching tournament picks:', error);
    res.status(500).json({ error: 'Failed to fetch tournament picks' });
  }
});

// Get player details
app.get('/api/players/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const seasonId = await getSeasonId(req);
    
    // Player info
    const playerResult = await pool.query('SELECT * FROM players WHERE id = $1', [id]);
    if (playerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found' });
    }
    
    // Player's picks with results for this season
    const picksResult = await pool.query(`
      SELECT 
        pk.*,
        t.short_name as tournament_name,
        t.full_name as tournament_full_name,
        t.sort_order,
        g.name as golfer_name,
        tr.position,
        tr.position_numeric,
        tr.made_cut
      FROM picks pk
      JOIN tournaments t ON pk.tournament_id = t.id
      JOIN golfers g ON pk.golfer_id = g.id
      LEFT JOIN tournament_results tr ON tr.tournament_id = pk.tournament_id AND tr.golfer_id = pk.golfer_id
      WHERE pk.player_id = $1 AND t.season_id = $2
      ORDER BY t.sort_order
    `, [id, seasonId]);
    
    // Calculate stats
    // Note: earnings already includes bonus
    const picks = picksResult.rows;
    const totalWinnings = picks.reduce((sum, p) => sum + Number(p.earnings), 0);
    const totalBonus = picks.reduce((sum, p) => sum + Number(p.bonus), 0);
    const totalBaseEarnings = totalWinnings - totalBonus;
    const cutsMade = picks.filter(p => p.made_cut).length;
    const avgFinish = picks.filter(p => p.position_numeric).reduce((sum, p) => sum + p.position_numeric, 0) / 
                      picks.filter(p => p.position_numeric).length || 0;
    
    res.json({
      ...playerResult.rows[0],
      total_earnings: totalBaseEarnings,
      total_bonus: totalBonus,
      total_winnings: totalWinnings,
      cuts_made: cutsMade,
      tournaments_played: picks.length,
      avg_finish: avgFinish.toFixed(1),
      cut_rate: ((picks.length - cutsMade) / picks.length * 100).toFixed(1),
      picks: picks.map(p => ({
        ...p,
        base_earnings: Number(p.earnings) - Number(p.bonus),
        bonus: Number(p.bonus),
        total: Number(p.earnings)  // earnings already includes bonus
      }))
    });
  } catch (error) {
    console.error('Error fetching player:', error);
    res.status(500).json({ error: 'Failed to fetch player' });
  }
});

// Get all players
app.get('/api/players', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        p.*,
        COALESCE(SUM(pk.earnings + pk.bonus), 0)::bigint as total_winnings
      FROM players p
      LEFT JOIN picks pk ON p.id = pk.player_id
      GROUP BY p.id
      ORDER BY total_winnings DESC
    `);
    res.json(result.rows.map(r => ({
      ...r,
      total_winnings: Number(r.total_winnings)
    })));
  } catch (error) {
    console.error('Error fetching players:', error);
    res.status(500).json({ error: 'Failed to fetch players' });
  }
});

// Get player-tournament matrix (for tournaments view)
app.get('/api/standings/matrix', async (req, res) => {
  try {
    const seasonId = await getSeasonId(req);
    const seasonYear = await getSeasonYear(req);
    
    // Get all tournaments in order with full details for this season
    const tournamentsResult = await pool.query(`
      SELECT id, short_name, purse, date_range FROM tournaments WHERE season_id = $1 ORDER BY sort_order
    `, [seasonId]);
    const tournaments = tournamentsResult.rows;
    
    // Get all players with their total winnings for this season (filtered by season_players)
    const playersResult = await pool.query(`
      SELECT 
        p.id,
        p.name,
        COALESCE(SUM(pk.earnings), 0)::bigint as total_winnings
      FROM players p
      JOIN season_players sp ON p.id = sp.player_id AND sp.season_year = $2
      LEFT JOIN (
        SELECT pk.* FROM picks pk
        JOIN tournaments t ON pk.tournament_id = t.id
        WHERE t.season_id = $1
      ) pk ON p.id = pk.player_id
      GROUP BY p.id, p.name
      ORDER BY total_winnings DESC, p.name ASC
    `, [seasonId, seasonYear]);
    
    // Get all picks with earnings by tournament for this season
    const picksResult = await pool.query(`
      SELECT 
        pk.player_id,
        pk.tournament_id,
        pk.earnings
      FROM picks pk
      JOIN tournaments t ON pk.tournament_id = t.id
      WHERE t.season_id = $1
    `, [seasonId]);
    
    // Build lookup map for picks
    const picksMap = {};
    picksResult.rows.forEach(pick => {
      const key = `${pick.player_id}-${pick.tournament_id}`;
      picksMap[key] = Number(pick.earnings);
    });
    
    // Calculate total collected per tournament
    const tournamentCollected = {};
    picksResult.rows.forEach(pick => {
      if (!tournamentCollected[pick.tournament_id]) {
        tournamentCollected[pick.tournament_id] = 0;
      }
      tournamentCollected[pick.tournament_id] += Number(pick.earnings);
    });
    
    // Calculate total purse across all tournaments
    const totalPurse = tournaments.reduce((sum, t) => sum + Number(t.purse), 0);
    
    // Build tournament stats with running totals
    let remainingPurse = totalPurse;
    const tournamentStats = {};
    tournaments.forEach(t => {
      const collected = tournamentCollected[t.id] || 0;
      const purse = Number(t.purse);
      const purseShare = purse > 0 ? ((collected / purse) * 100).toFixed(1) : '0.0';
      
      tournamentStats[shortenTournamentName(t.short_name)] = {
        purse: purse,
        date: t.date_range || '',
        collected: collected,
        purseShare: purseShare + '%',
        remainingPurse: remainingPurse,
        remainingPursePercent: ((remainingPurse / totalPurse) * 100).toFixed(1) + '%'
      };
      
      remainingPurse -= purse;
    });
    
    // Build player rows with tournament columns
    const players = playersResult.rows.map(player => {
      const tournamentWinnings = {};
      tournaments.forEach(t => {
        const key = `${player.id}-${t.id}`;
        tournamentWinnings[shortenTournamentName(t.short_name)] = picksMap[key] || 0;
      });
      return {
        id: player.id,
        name: player.name,
        total_winnings: Number(player.total_winnings),
        tournaments: tournamentWinnings
      };
    });
    
    res.json({
      tournaments: tournaments.map(t => shortenTournamentName(t.short_name)),
      tournamentStats,
      totalPurse,
      players
    });
  } catch (error) {
    console.error('Error fetching standings matrix:', error);
    res.status(500).json({ error: 'Failed to fetch standings matrix' });
  }
});

// Get player statistics (average finish, cut rate, top finish) with tournament breakdown
app.get('/api/standings/player-stats', async (req, res) => {
  try {
    const seasonId = await getSeasonId(req);
    const seasonYear = await getSeasonYear(req);
    
    // Get tournaments in order for this season
    const tournamentsResult = await pool.query(`
      SELECT id, short_name FROM tournaments WHERE season_id = $1 ORDER BY sort_order
    `, [seasonId]);
    const tournaments = tournamentsResult.rows;
    
    // Get player stats for this season (filtered by season_players)
    const statsResult = await pool.query(`
      SELECT 
        p.id,
        p.name,
        COUNT(pk.id) as tournaments_played,
        COUNT(CASE WHEN tr.made_cut = false THEN 1 END) as missed_cuts,
        MIN(tr.position_numeric) as top_finish,
        AVG(CASE WHEN tr.position_numeric IS NOT NULL THEN tr.position_numeric ELSE 85 END) as avg_finish
      FROM players p
      JOIN season_players sp ON p.id = sp.player_id AND sp.season_year = $2
      LEFT JOIN (
        SELECT pk.*, t.season_id FROM picks pk
        JOIN tournaments t ON pk.tournament_id = t.id
        WHERE t.season_id = $1
      ) pk ON p.id = pk.player_id
      LEFT JOIN tournament_results tr ON tr.tournament_id = pk.tournament_id AND tr.golfer_id = pk.golfer_id
      GROUP BY p.id, p.name
      ORDER BY avg_finish ASC NULLS LAST
    `, [seasonId, seasonYear]);
    
    // Get individual tournament finishes for this season
    const finishesResult = await pool.query(`
      SELECT 
        pk.player_id,
        pk.tournament_id,
        COALESCE(tr.position_numeric, 85) as finish
      FROM picks pk
      JOIN tournaments t ON pk.tournament_id = t.id
      LEFT JOIN tournament_results tr ON tr.tournament_id = pk.tournament_id AND tr.golfer_id = pk.golfer_id
      WHERE t.season_id = $1
    `, [seasonId]);
    
    // Get tournament summary stats for this season
    const tournamentSummaryResult = await pool.query(`
      SELECT 
        t.id,
        t.short_name,
        MIN(COALESCE(tr.position_numeric, 85)) as top_finish,
        AVG(COALESCE(tr.position_numeric, 85)) as avg_finish,
        COUNT(CASE WHEN tr.made_cut = false THEN 1 END)::float / NULLIF(COUNT(*), 0)::float * 100 as cut_rate
      FROM tournaments t
      LEFT JOIN picks pk ON t.id = pk.tournament_id
      LEFT JOIN tournament_results tr ON tr.tournament_id = pk.tournament_id AND tr.golfer_id = pk.golfer_id
      WHERE t.season_id = $1
      GROUP BY t.id, t.short_name
      ORDER BY t.sort_order
    `, [seasonId]);
    
    // Build tournament summary map
    const tournamentSummary = {};
    tournamentSummaryResult.rows.forEach(row => {
      const name = shortenTournamentName(row.short_name);
      tournamentSummary[name] = {
        topFinish: row.top_finish ? Number(row.top_finish) : null,
        avgFinish: row.avg_finish ? Number(row.avg_finish).toFixed(1) : null,
        cutRate: row.cut_rate ? Number(row.cut_rate).toFixed(1) + '%' : '0.0%'
      };
    });
    
    // Build lookup map
    const finishesMap = {};
    finishesResult.rows.forEach(row => {
      const key = `${row.player_id}-${row.tournament_id}`;
      finishesMap[key] = row.finish;
    });
    
    const players = statsResult.rows.map(r => {
      const tournamentFinishes = {};
      tournaments.forEach(t => {
        const key = `${r.id}-${t.id}`;
        const name = shortenTournamentName(t.short_name);
        tournamentFinishes[name] = finishesMap[key] || null;
      });
      
      return {
        id: r.id,
        name: r.name,
        tournaments_played: Number(r.tournaments_played),
        missed_cuts: Number(r.missed_cuts),
        top_finish: r.top_finish ? Number(r.top_finish) : null,
        avg_finish: r.avg_finish ? Number(r.avg_finish).toFixed(1) : null,
        cut_rate: r.tournaments_played > 0 
          ? ((r.missed_cuts / r.tournaments_played) * 100).toFixed(0) + '%'
          : '0%',
        finishes: tournamentFinishes
      };
    });
    
    res.json({
      tournaments: tournaments.map(t => shortenTournamentName(t.short_name)),
      tournamentSummary,
      players
    });
  } catch (error) {
    console.error('Error fetching player stats:', error);
    res.status(500).json({ error: 'Failed to fetch player stats' });
  }
});

// Get player-tournament golfer picks matrix
app.get('/api/standings/picks-matrix', async (req, res) => {
  try {
    const seasonId = await getSeasonId(req);
    const seasonYear = await getSeasonYear(req);
    const now = new Date();
    
    // Get all tournaments in order for this season (include start_time)
    const tournamentsResult = await pool.query(`
      SELECT id, short_name, start_time FROM tournaments WHERE season_id = $1 ORDER BY sort_order
    `, [seasonId]);
    const tournaments = tournamentsResult.rows;
    
    // Build set of tournament IDs that have started (picks can be shown)
    const startedTournamentIds = new Set(
      tournaments
        .filter(t => t.start_time && new Date(t.start_time) <= now)
        .map(t => t.id)
    );
    
    // Get all players for this season (filtered by season_players)
    const playersResult = await pool.query(`
      SELECT 
        p.id,
        p.name,
        COALESCE(SUM(pk.earnings), 0)::bigint as total_winnings
      FROM players p
      JOIN season_players sp ON p.id = sp.player_id AND sp.season_year = $2
      LEFT JOIN (
        SELECT pk.* FROM picks pk
        JOIN tournaments t ON pk.tournament_id = t.id
        WHERE t.season_id = $1
      ) pk ON p.id = pk.player_id
      GROUP BY p.id, p.name
      ORDER BY total_winnings DESC, p.name ASC
    `, [seasonId, seasonYear]);
    
    // Get all picks with golfer names for this season
    const picksResult = await pool.query(`
      SELECT 
        pk.player_id,
        pk.tournament_id,
        g.name as golfer_name
      FROM picks pk
      JOIN golfers g ON pk.golfer_id = g.id
      JOIN tournaments t ON pk.tournament_id = t.id
      WHERE t.season_id = $1
    `, [seasonId]);
    
    // Build lookup map for picks
    const picksMap = {};
    picksResult.rows.forEach(pick => {
      const key = `${pick.player_id}-${pick.tournament_id}`;
      picksMap[key] = pick.golfer_name;
    });
    
    // Build player rows with tournament columns
    // Only show picks for tournaments that have started
    const players = playersResult.rows.map(player => {
      const tournamentPicks = {};
      tournaments.forEach(t => {
        const key = `${player.id}-${t.id}`;
        const shortName = shortenTournamentName(t.short_name);
        
        // Only show pick if tournament has started
        if (startedTournamentIds.has(t.id)) {
          tournamentPicks[shortName] = picksMap[key] || null;
        } else {
          // Tournament hasn't started - hide picks (show as locked)
          tournamentPicks[shortName] = picksMap[key] ? '🔒' : null;
        }
      });
      return {
        id: player.id,
        name: player.name,
        picks: tournamentPicks
      };
    });
    
    // Include locked status for each tournament in response
    const tournamentStatus = {};
    tournaments.forEach(t => {
      const shortName = shortenTournamentName(t.short_name);
      tournamentStatus[shortName] = {
        started: startedTournamentIds.has(t.id),
        start_time: t.start_time
      };
    });
    
    res.json({
      tournaments: tournaments.map(t => shortenTournamentName(t.short_name)),
      tournamentStatus,
      players
    });
  } catch (error) {
    console.error('Error fetching picks matrix:', error);
    res.status(500).json({ error: 'Failed to fetch picks matrix' });
  }
});

// Get weekly breakdown for standings chart
app.get('/api/standings/weekly', async (req, res) => {
  try {
    // Note: earnings already includes bonus
    const result = await pool.query(`
      SELECT 
        p.id as player_id,
        p.name as player_name,
        t.id as tournament_id,
        t.short_name as tournament_name,
        t.sort_order,
        COALESCE(pk.earnings, 0)::bigint as week_total,
        SUM(COALESCE(pk.earnings, 0)) OVER (
          PARTITION BY p.id 
          ORDER BY t.sort_order
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        )::bigint as cumulative_total
      FROM players p
      CROSS JOIN tournaments t
      LEFT JOIN picks pk ON p.id = pk.player_id AND t.id = pk.tournament_id
      ORDER BY p.id, t.sort_order
    `);
    
    // Group by player
    const byPlayer = {};
    result.rows.forEach(row => {
      if (!byPlayer[row.player_id]) {
        byPlayer[row.player_id] = {
          player_id: row.player_id,
          player_name: row.player_name,
          weeks: []
        };
      }
      byPlayer[row.player_id].weeks.push({
        tournament_id: row.tournament_id,
        tournament_name: row.tournament_name,
        week_total: Number(row.week_total),
        cumulative_total: Number(row.cumulative_total)
      });
    });
    
    res.json(Object.values(byPlayer));
  } catch (error) {
    console.error('Error fetching weekly standings:', error);
    res.status(500).json({ error: 'Failed to fetch weekly standings' });
  }
});

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

// Serve frontend for all other routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Start server
app.listen(PORT, () => {
  console.log(`🏌️ Miller Lite Fantasy Golf server running at http://localhost:${PORT}`);
});

