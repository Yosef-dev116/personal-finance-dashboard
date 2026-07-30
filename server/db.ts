import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const { Pool } = pg;

// Defaults to false (unverified) because Neon's pooler endpoint presents a
// cert chain that isn't always verifiable in every deploy environment.
// Set DB_SSL_REJECT_UNAUTHORIZED=true once the chain has been verified.
export const pool: pg.Pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === "true",
  },
});
