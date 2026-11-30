import mysql from "mysql2/promise";

let pool;

function getPool() {
  if (!pool) {
    const required = ["DB_HOST", "DB_USER", "DB_NAME"];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length || !process.env.DB_PASSWORD) {
      throw new Error(`Missing database configuration: ${[...missing, ...(!process.env.DB_PASSWORD ? ["DB_PASSWORD"] : [])].join(", ")}`);
    }

    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });
  }

  return pool;
}

export async function query(sql, values = []) {
  const [results] = await getPool().execute(sql, values);
  return results;
}

export async function withTransaction(callback) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const execute = async (sql, values = []) => {
      const [results] = await connection.execute(sql, values);
      return results;
    };
    const result = await callback(execute);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error("Could not roll back database transaction:", rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function tableColumns(tableName) {
  const rows = await query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    [tableName],
  );
  return new Set(rows.map((row) => row.COLUMN_NAME));
}
