import pg from 'pg';
import XLSX from 'xlsx';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { Client } = pg;

async function seedDatabase() {
  const client = new Client({
    host: process.env.PGHOST || 'localhost',
    port: process.env.PGPORT || 5432,
    user: process.env.PGUSER || process.env.USER || 'postgres',
    password: process.env.PGPASSWORD || '',
    database: 'millerlite'
  });

  try {
    await client.connect();
    console.log('Connected to database');

    // Load Excel file
    const excelPath = path.join(__dirname, '..', '2025 Miller Lite Shithole Fraternity Tour.xlsx');
    const workbook = XLSX.readFile(excelPath);
    
    // ============ SEED TOURNAMENTS ============
    console.log('Seeding tournaments...');
    const tournamentsSheet = workbook.Sheets['Tournaments'];
    const tournamentsData = XLSX.utils.sheet_to_json(tournamentsSheet, { header: 1 });
    
    const tournaments = [];
    // Row 0 is header row, data starts at row 1
    for (let i = 1; i < tournamentsData.length; i++) {
      const row = tournamentsData[i];
      if (row[0] && typeof row[0] === 'string') {
        // Column 0 = Short Name, Column 1 = Full Name, Column 4 = date_range, Column 5 = Course, Column 6 = Purse
        let shortName = row[0].trim();
        // Fix typo in spreadsheet
        if (shortName === 'RBC Candian') shortName = 'RBC Canadian';
        
        tournaments.push({
          short_name: shortName,
          full_name: row[1] || shortName,
          course: row[5] || null,
          date_range: row[4] || null,
          purse: parseInt(row[6]) || 0,
          sort_order: i
        });
      }
    }
    
    for (const t of tournaments) {
      await client.query(
        `INSERT INTO tournaments (short_name, full_name, course, date_range, purse, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (short_name) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           course = EXCLUDED.course,
           date_range = EXCLUDED.date_range,
           purse = EXCLUDED.purse,
           sort_order = EXCLUDED.sort_order`,
        [t.short_name, t.full_name, t.course, t.date_range, t.purse, t.sort_order]
      );
    }
    console.log(`Inserted ${tournaments.length} tournaments`);

    // ============ SEED PLAYERS ============
    console.log('Seeding players...');
    const standingsSheet = workbook.Sheets['2025 Standings'];
    const standingsData = XLSX.utils.sheet_to_json(standingsSheet, { header: 1 });
    
    // Players are in the leaderboard section (rows 10-28, column 0 = name, column 1 = city)
    // Row 9 is header row
    const players = [];
    for (let i = 10; i <= 28; i++) {
      const row = standingsData[i];
      if (row && row[0] && row[0] !== 'Player' && typeof row[0] === 'string') {
        players.push({
          name: row[0].trim(),
          city: row[1] && typeof row[1] === 'string' ? row[1].trim() : null
        });
      }
    }
    
    for (const p of players) {
      await client.query(
        `INSERT INTO players (name, city)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [p.name, p.city]
      );
    }
    console.log(`Inserted ${players.length} players`);

    // ============ SEED RESULTS ============
    console.log('Seeding tournament results...');
    const resultsSheet = workbook.Sheets['Results'];
    const resultsData = XLSX.utils.sheet_to_json(resultsSheet, { header: 1 });
    
    // Get tournament mapping
    const tournamentMap = {};
    const tournamentRes = await client.query('SELECT id, short_name FROM tournaments');
    for (const t of tournamentRes.rows) {
      tournamentMap[t.short_name] = t.id;
    }
    
    let resultsCount = 0;
    const golfersSet = new Set();
    
    // Results format (from XLSX):
    // col[0]=tournament, col[1]=position, col[2]=player_name, col[3]=score, 
    // col[4-7]=rounds, col[8]=total, col[9]=earnings
    
    // First pass: collect all golfer names
    for (let i = 0; i < resultsData.length; i++) {
      const row = resultsData[i];
      const tournamentName = row[0];
      const position = row[1];
      const playerName = row[2];
      
      // Skip header rows
      if (tournamentName === 'POS' || position === 'PLAYER') continue;
      
      // We need a valid tournament and player name
      if (tournamentName && tournamentMap[tournamentName] && playerName && typeof playerName === 'string') {
        golfersSet.add(playerName.trim());
      }
    }
    
    // Insert all golfers
    for (const golferName of golfersSet) {
      await client.query(
        `INSERT INTO golfers (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
        [golferName]
      );
    }
    console.log(`Inserted ${golfersSet.size} golfers`);
    
    // Get golfer mapping
    const golferMap = {};
    const golferRes = await client.query('SELECT id, name FROM golfers');
    for (const g of golferRes.rows) {
      golferMap[g.name] = g.id;
    }
    
    // Second pass: insert results
    for (let i = 0; i < resultsData.length; i++) {
      const row = resultsData[i];
      const tournamentName = row[0];
      const position = row[1];
      const playerName = row[2];
      
      // Skip header rows  
      if (tournamentName === 'POS' || position === 'PLAYER') continue;
      
      // Skip if not a valid tournament or player
      if (!tournamentName || !tournamentMap[tournamentName] || !playerName || typeof playerName !== 'string') {
        continue;
      }
      
      const golferName = playerName.trim();
      const golferId = golferMap[golferName];
      const tournamentId = tournamentMap[tournamentName];
      
      if (!golferId || !tournamentId) continue;
      
      const positionStr = position?.toString() || null;
      let positionNumeric = null;
      if (positionStr) {
        const match = positionStr.toString().replace('T', '').match(/\d+/);
        if (match) positionNumeric = parseInt(match[0]);
      }
      
      const madeCut = positionStr !== 'CUT' && positionStr !== 'WD' && positionStr !== '-';
      
      // Parse earnings - column 9
      let earnings = 0;
      if (row[9] && row[9] !== '--' && row[9] !== 'NaN' && !isNaN(row[9])) {
        earnings = parseInt(row[9]) || 0;
      }
      
      try {
        await client.query(
          `INSERT INTO tournament_results 
           (tournament_id, golfer_id, position, position_numeric, score, round1, round2, round3, round4, total, earnings, made_cut)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (tournament_id, golfer_id) DO UPDATE SET
             position = EXCLUDED.position,
             position_numeric = EXCLUDED.position_numeric,
             score = EXCLUDED.score,
             earnings = EXCLUDED.earnings,
             made_cut = EXCLUDED.made_cut`,
          [
            tournamentId,
            golferId,
            positionStr,
            positionNumeric,
            row[3]?.toString() || null,  // score
            row[4]?.toString() || null,  // r1
            row[5]?.toString() || null,  // r2
            row[6]?.toString() || null,  // r3
            row[7]?.toString() || null,  // r4
            row[8]?.toString() || null,  // total
            earnings,
            madeCut
          ]
        );
        resultsCount++;
      } catch (err) {
        // Skip duplicates silently
      }
    }
    console.log(`Inserted ${resultsCount} tournament results`);

    // ============ SEED PICKS AND EARNINGS ============
    console.log('Seeding picks and earnings...');
    
    // Get player mapping
    const playerMap = {};
    const playerRes = await client.query('SELECT id, name FROM players');
    for (const p of playerRes.rows) {
      playerMap[p.name] = p.id;
    }
    
    // Get tournament order from header row (row 53, columns 9+)
    const headerRow = standingsData[53];
    const tournamentOrder = [];
    for (let col = 9; col < headerRow.length; col++) {
      if (headerRow[col] && typeof headerRow[col] === 'string') {
        tournamentOrder.push(headerRow[col]);
      }
    }
    console.log(`Found ${tournamentOrder.length} tournaments in picks header`);
    
    // Get tournament ID mapping
    const tournamentIdMap = {};
    const allTournaments = await client.query('SELECT id, short_name FROM tournaments');
    for (const t of allTournaments.rows) {
      tournamentIdMap[t.short_name] = t.id;
    }
    
    let picksCount = 0;
    
    // Process each player (rows 54-72 = 19 players)
    for (let i = 54; i <= 72; i++) {
      const row = standingsData[i];
      if (!row || !row[6] || row[6] === 'Player') continue;
      
      const playerName = row[6].trim();
      const playerId = playerMap[playerName];
      if (!playerId) {
        console.log(`Player not found: ${playerName}`);
        continue;
      }
      
      // Get earnings for this player (from rows 10-28, column 6 = player name)
      let earningsRow = null;
      for (let j = 10; j <= 28; j++) {
        if (standingsData[j] && standingsData[j][6] === playerName) {
          earningsRow = standingsData[j];
          break;
        }
      }
      
      // Get bonuses for this player (from rows 101-119)
      let bonusRow = null;
      for (let j = 101; j <= 119; j++) {
        if (standingsData[j] && standingsData[j][6] === playerName) {
          bonusRow = standingsData[j];
          break;
        }
      }
      
      // Process each tournament (columns 9-28)
      for (let colOffset = 0; colOffset < tournamentOrder.length; colOffset++) {
        const col = 9 + colOffset;
        const tournamentName = tournamentOrder[colOffset];
        const tournamentId = tournamentIdMap[tournamentName];
        
        if (!tournamentId) {
          // console.log(`Tournament not found: ${tournamentName}`);
          continue;
        }
        
        const golferName = row[col];
        if (!golferName || typeof golferName !== 'string') continue;
        
        let golferId = golferMap[golferName.trim()];
        
        // If golfer not found, try to add them
        if (!golferId) {
          try {
            const insertRes = await client.query(
              'INSERT INTO golfers (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id',
              [golferName.trim()]
            );
            if (insertRes.rows.length > 0) {
              golferId = insertRes.rows[0].id;
              golferMap[golferName.trim()] = golferId;
            } else {
              const getRes = await client.query('SELECT id FROM golfers WHERE name = $1', [golferName.trim()]);
              if (getRes.rows.length > 0) {
                golferId = getRes.rows[0].id;
                golferMap[golferName.trim()] = golferId;
              }
            }
          } catch (e) {
            console.log(`Could not add golfer: ${golferName}`);
            continue;
          }
        }
        
        if (!golferId) continue;
        
        // Get earnings and bonus for this tournament
        const earnings = earningsRow && earningsRow[col] ? parseInt(earningsRow[col]) || 0 : 0;
        const bonus = bonusRow && bonusRow[col] ? parseInt(bonusRow[col]) || 0 : 0;
        
        try {
          await client.query(
            `INSERT INTO picks (player_id, tournament_id, golfer_id, earnings, bonus)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (player_id, tournament_id) DO UPDATE SET
               golfer_id = EXCLUDED.golfer_id,
               earnings = EXCLUDED.earnings,
               bonus = EXCLUDED.bonus`,
            [playerId, tournamentId, golferId, earnings, bonus]
          );
          picksCount++;
        } catch (err) {
          console.log(`Error inserting pick: ${err.message}`);
        }
      }
    }
    
    console.log(`Inserted ${picksCount} picks`);
    
    // Verify data
    const stats = await client.query(`
      SELECT 
        (SELECT COUNT(*) FROM tournaments) as tournaments,
        (SELECT COUNT(*) FROM players) as players,
        (SELECT COUNT(*) FROM golfers) as golfers,
        (SELECT COUNT(*) FROM tournament_results) as results,
        (SELECT COUNT(*) FROM picks) as picks
    `);
    
    console.log('\n=== Database Stats ===');
    console.log(`Tournaments: ${stats.rows[0].tournaments}`);
    console.log(`Players: ${stats.rows[0].players}`);
    console.log(`Golfers: ${stats.rows[0].golfers}`);
    console.log(`Tournament Results: ${stats.rows[0].results}`);
    console.log(`Picks: ${stats.rows[0].picks}`);
    
    console.log('\nDatabase seeded successfully!');
    await client.end();
    
  } catch (error) {
    console.error('Error seeding database:', error);
    process.exit(1);
  }
}

seedDatabase();

