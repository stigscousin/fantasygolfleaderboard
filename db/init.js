import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { Client } = pg;

async function initDatabase() {
  // Connect to postgres to create the database
  const adminClient = new Client({
    host: process.env.PGHOST || 'localhost',
    port: process.env.PGPORT || 5432,
    user: process.env.PGUSER || process.env.USER || 'postgres',
    password: process.env.PGPASSWORD || '',
    database: 'postgres'
  });

  try {
    await adminClient.connect();
    
    // Check if database exists
    const dbCheck = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = 'millerlite'"
    );
    
    if (dbCheck.rows.length === 0) {
      console.log('Creating database: millerlite');
      await adminClient.query('CREATE DATABASE millerlite');
    } else {
      console.log('Database millerlite already exists');
    }
    
    await adminClient.end();
    
    // Connect to the new database and run schema
    const client = new Client({
      host: process.env.PGHOST || 'localhost',
      port: process.env.PGPORT || 5432,
      user: process.env.PGUSER || process.env.USER || 'postgres',
      password: process.env.PGPASSWORD || '',
      database: 'millerlite'
    });
    
    await client.connect();
    
    // Read and execute schema
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');
    
    console.log('Running schema...');
    await client.query(schema);
    
    console.log('Database initialized successfully!');
    await client.end();
    
  } catch (error) {
    console.error('Error initializing database:', error);
    process.exit(1);
  }
}

initDatabase();

