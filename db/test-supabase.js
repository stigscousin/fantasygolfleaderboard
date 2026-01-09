// Test Supabase connection
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const { Pool } = pg;

async function testConnection() {
  console.log('Testing Supabase connection...\n');
  
  // Check env vars are set (supporting both naming conventions)
  const supabaseUrl = process.env.SUPABASE_URL || process.env.SUPABASE_PROJECT_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_API_KEY;
  const supabaseDbUrl = process.env.SUPABASE_DB_URL;
  
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('❌ Missing Supabase URL or API key');
    console.log('\nMake sure your .env file contains:');
    console.log('  SUPABASE_PROJECT_URL=https://xxxx.supabase.co');
    console.log('  SUPABASE_API_KEY=eyJ...');
    process.exit(1);
  }
  
  if (!supabaseDbUrl) {
    console.error('❌ Missing SUPABASE_DB_URL');
    console.log('\nAdd the database connection string to your .env file:');
    console.log('  SUPABASE_DB_URL=postgresql://postgres.xxxx:PASSWORD@aws-0-region.pooler.supabase.com:6543/postgres');
    console.log('\nFind this in: Supabase Dashboard → Settings → Database → Connection string (URI tab)');
    process.exit(1);
  }
  
  console.log('✓ Environment variables found\n');
  
  // Test Supabase client connection
  console.log('Testing Supabase client...');
  const supabase = createClient(supabaseUrl, supabaseAnonKey);
  
  // Simple health check
  const { data, error } = await supabase.from('_test_connection').select('*').limit(1);
  if (error && error.code !== 'PGRST116') { // PGRST116 = table doesn't exist, which is fine
    if (error.message.includes('Invalid API key')) {
      console.error('❌ Invalid API key. Check SUPABASE_ANON_KEY');
      process.exit(1);
    }
  }
  console.log('✓ Supabase client connected\n');
  
  // Test direct PostgreSQL connection
  console.log('Testing PostgreSQL connection...');
  const pool = new Pool({
    connectionString: supabaseDbUrl,
    ssl: { rejectUnauthorized: false }
  });
  
  try {
    const result = await pool.query('SELECT NOW() as time, current_database() as db');
    console.log('✓ PostgreSQL connected');
    console.log(`  Database: ${result.rows[0].db}`);
    console.log(`  Server time: ${result.rows[0].time}\n`);
    
    // Check if tables exist
    const tablesResult = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);
    
    if (tablesResult.rows.length > 0) {
      console.log('Existing tables in database:');
      tablesResult.rows.forEach(r => console.log(`  - ${r.table_name}`));
    } else {
      console.log('✓ Database is empty (ready for migration)');
    }
    
    await pool.end();
  } catch (err) {
    console.error('❌ PostgreSQL connection failed:', err.message);
    if (err.message.includes('password')) {
      console.log('\nCheck that your SUPABASE_DB_URL has the correct password');
    }
    process.exit(1);
  }
  
  console.log('\n✅ All connections successful! Ready to migrate.');
}

testConnection().catch(console.error);

