const mysql = require('mysql2/promise');
const { Pool: PgPool, types: pgTypes } = require('pg');
require('dotenv').config();

// ============================================================================
// CẤU HÌNH CHUYỂN ĐỔI DATABASE: LOCAL MYSQL WORKBENCH <-> NEON (POSTGRESQL)
// ============================================================================
// - Khi test hệ thống ở Local với MySQL Workbench:
//   Đặt DB_CLIENT=mysql (hoặc xóa/comment dòng DATABASE_URL trong file .env)
// - Khi deploy lên Railway kết nối Neon PostgreSQL:
//   Đặt DB_CLIENT=neon (hoặc chỉ cần khai báo DATABASE_URL=postgresql://... trong .env)
// ============================================================================
const rawClient = (process.env.DB_CLIENT || '').trim().toLowerCase();
const hasNeonUrl = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
const useNeon = rawClient === 'neon' || rawClient === 'postgres' || rawClient === 'postgresql' || (rawClient !== 'mysql' && hasNeonUrl);

// Bản đồ Khóa chính (Primary Key) của 12 bảng để giả lập result.insertId chuẩn như mysql2
const TABLE_PRIMARY_KEYS = {
  bang_luong: 'ma_bang_luong',
  ca_lam_viec: 'ma_ca',
  cham_cong: 'ma_cham_cong',
  don_nghi_phep: 'ma_don',
  don_tang_ca: 'ma_don',
  hop_dong_lao_dong: 'ma_hop_dong',
  lich_lam_viec: 'id',
  nhan_vien: 'ma_nhan_vien',
  nhat_ky_email: 'ma_nhat_ky',
  nhat_ky_he_thong: 'ma_nhat_ky',
  phong_ban: 'ma_phong_ban',
  tai_khoan: 'ma_tai_khoan',
};

// ============================================================================
// PHẦN 1: KẾT NỐI LOCAL MYSQL WORKBENCH (GIỮ NGUYÊN CODE GỐC ĐỂ TEST LOCAL)
// ============================================================================
/*
// Đoạn code gốc kết nối trực tiếp MySQL Workbench:
const mysqlPoolOriginal = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'Mai12345',
  database: process.env.DB_NAME || 'visionhr',
  timezone: '+07:00',
  dateStrings: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
});
*/

function createLocalMysqlPool() {
  const mysqlPool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'Mai12345',
    database: process.env.DB_NAME || 'visionhr',
    timezone: '+07:00',
    dateStrings: true,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  });
  mysqlPool.isPostgres = false;
  mysqlPool.dbMode = 'mysql';
  return mysqlPool;
}

// ============================================================================
// PHẦN 2: KẾT NỐI NEON SERVERLESS POSTGRESQL (DÙNG CHO DEPLOY RAILWAY / CLOUD)
// ============================================================================
function expandMysqlPlaceholders(sql, params) {
  if (!Array.isArray(params) || params.length === 0) {
    return { sql, params: [] };
  }

  let paramIdx = 0;
  let outSql = '';
  const outParams = [];
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      if (inSingleQuote && sql[i + 1] === "'") {
        outSql += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      outSql += ch;
      continue;
    }

    if (!inSingleQuote && ch === '?') {
      const val = params[paramIdx++];
      // Kiểm tra mẫu bulk INSERT: VALUES ?
      const lookbehind = outSql.slice(-20).toUpperCase();
      if (/\bVALUES\s*$/.test(lookbehind) && Array.isArray(val) && Array.isArray(val[0])) {
        const rowPlaceholders = val
          .map((row) => {
            const cols = row.map((cell) => {
              outParams.push(cell);
              return '?';
            });
            return `(${cols.join(', ')})`;
          })
          .join(', ');
        outSql += rowPlaceholders;
      } else if (Array.isArray(val)) {
        // Kiểm tra mẫu IN (?) với mảng tham số
        if (val.length === 0) {
          outSql += 'NULL';
        } else {
          const itemPlaceholders = val
            .map((item) => {
              outParams.push(item);
              return '?';
            })
            .join(', ');
          outSql += itemPlaceholders;
        }
      } else {
        outParams.push(val);
        outSql += '?';
      }
      continue;
    }

    outSql += ch;
  }

  return { sql: outSql, params: outParams };
}

function translateToPostgresSql(rawSql) {
  let out = '';
  let i = 0;
  let inSingleQuote = false;

  // Quét từng đoạn ngoài dấu nháy đơn để giữ nguyên mọi chuỗi literal tiếng Việt
  let buffer = '';
  const flushOutsideBuffer = (chunk) => {
    let c = chunk;
    // 1. Chuyển backtick `ten` -> "ten"
    c = c.replace(/`([^`]+)`/g, '"$1"');
    // 2. Bảo toàn tên alias camelCase (vd: AS employeeName -> AS "employeeName")
    c = c.replace(/\bAS\s+([a-z][A-Za-z0-9_]*[A-Z][A-Za-z0-9_]*)\b/g, 'AS "$1"');
    return c;
  };

  while (i < rawSql.length) {
    const ch = rawSql[i];
    if (ch === "'" && rawSql[i - 1] !== '\\') {
      if (!inSingleQuote) {
        out += flushOutsideBuffer(buffer);
        buffer = '';
        inSingleQuote = true;
        out += ch;
      } else if (rawSql[i + 1] === "'") {
        out += "''";
        i += 2;
        continue;
      } else {
        inSingleQuote = false;
        out += ch;
      }
    } else if (inSingleQuote) {
      out += ch;
    } else {
      buffer += ch;
    }
    i++;
  }
  if (buffer) {
    out += flushOutsideBuffer(buffer);
  }

  // 3. Chuyển ? -> $1, $2, ... ngoài chuỗi nháy đơn
  let paramCount = 0;
  let pgSql = '';
  inSingleQuote = false;
  for (let idx = 0; idx < out.length; idx++) {
    const ch = out[idx];
    if (ch === "'" && out[idx - 1] !== '\\') {
      if (inSingleQuote && out[idx + 1] === "'") {
        pgSql += "''";
        idx++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      pgSql += ch;
    } else if (!inSingleQuote && ch === '?') {
      paramCount++;
      pgSql += `$${paramCount}`;
    } else {
      pgSql += ch;
    }
  }

  return pgSql;
}

async function syncPostgresSequence(pgPool, tableName, pk) {
  try {
    const seqRes = await pgPool.query('SELECT pg_get_serial_sequence($1, $2) AS seq', [tableName, pk]);
    const seq = seqRes.rows[0]?.seq;
    if (!seq) return;
    const maxRes = await pgPool.query(`SELECT COALESCE(MAX("${pk}"), 0) AS max_id FROM "${tableName}"`);
    const maxId = Number(maxRes.rows[0]?.max_id || 0);
    await pgPool.query('SELECT setval($1, $2, $3)', [seq, Math.max(maxId, 1), maxId > 0]);
  } catch (err) {
    console.warn(`[Database] Không thể đồng bộ sequence cho ${tableName}:`, err.message);
  }
}

async function syncAllPostgresSequences(pgPool) {
  for (const [tableName, pk] of Object.entries(TABLE_PRIMARY_KEYS)) {
    await syncPostgresSequence(pgPool, tableName, pk);
  }
}

function createNeonPostgresPool() {
  // Giữ định dạng string YYYY-MM-DD, HH:MM:SS giống dateStrings: true của MySQL
  pgTypes.setTypeParser(1082, (val) => val); // DATE
  pgTypes.setTypeParser(1083, (val) => val); // TIME
  pgTypes.setTypeParser(1114, (val) => val); // TIMESTAMP
  pgTypes.setTypeParser(1184, (val) => val); // TIMESTAMPTZ
  pgTypes.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10))); // BIGINT / COUNT(*) -> Number

  const pgPool = new PgPool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });

  // Cố định múi giờ Việt Nam (UTC+7) cho mỗi kết nối Neon để CURRENT_DATE / LOCALTIME khớp giờ VN
  pgPool.on('connect', (client) => {
    client.query("SET TIME ZONE 'Asia/Ho_Chi_Minh'").catch(() => {});
  });

  // Tự động đồng bộ sequence của cả 12 bảng ngay khi khởi động để tránh lỗi trùng khóa chính (_pkey)
  const sequenceSyncPromise = syncAllPostgresSequences(pgPool).catch(() => {});

  const compatPool = {
    isPostgres: true,
    dbMode: 'neon',
    rawPool: pgPool,

    async query(sql, params = []) {
      const { sql: expandedSql, params: expandedParams } = expandMysqlPlaceholders(sql, params);
      let pgSql = translateToPostgresSql(expandedSql).trim();

      const upper = pgSql.toUpperCase();
      const isSelectLike =
        upper.startsWith('SELECT') ||
        upper.startsWith('WITH') ||
        upper.startsWith('SHOW') ||
        upper.startsWith('EXPLAIN');

      // Tự động thêm RETURNING <pk> cho INSERT để trả về insertId tương thích mysql2
      let insertTableName = null;
      let insertPk = null;
      if (upper.startsWith('INSERT')) {
        const matchTable = pgSql.match(/^INSERT\s+INTO\s+"?([a-zA-Z0-9_]+)"?/i);
        if (matchTable) {
          insertTableName = matchTable[1].toLowerCase();
          insertPk = TABLE_PRIMARY_KEYS[insertTableName] || null;
          if (insertPk && !/\bRETURNING\b/i.test(pgSql)) {
            pgSql = `${pgSql.replace(/;+\s*$/, '')} RETURNING "${insertPk}"`;
          }
        }
      }

      let result;
      try {
        result = await pgPool.query(pgSql, expandedParams);
      } catch (err) {
        if (
          err.code === '23505' &&
          insertTableName &&
          insertPk &&
          String(err.constraint || err.message || '').endsWith('_pkey')
        ) {
          await syncPostgresSequence(pgPool, insertTableName, insertPk);
          result = await pgPool.query(pgSql, expandedParams);
        } else {
          throw err;
        }
      }

      if (isSelectLike) {
        return [result.rows, result.fields];
      }

      const insertId = insertPk && result.rows && result.rows[0] ? result.rows[0][insertPk] : null;
      return [{ insertId, affectedRows: result.rowCount || 0 }, result.fields];
    },

    async getConnection() {
      const client = await pgPool.connect();
      return {
        query: (sql, params) => compatPool.query(sql, params),
        release: () => client.release(),
      };
    },

    async end() {
      await sequenceSyncPromise.catch(() => {});
      return pgPool.end();
    },
  };

  return compatPool;
}

const pool = useNeon ? createNeonPostgresPool() : createLocalMysqlPool();

console.log(
  pool.isPostgres
    ? '[Database] Đang kết nối tới Neon PostgreSQL (Cloud Mode).'
    : '[Database] Đang kết nối tới Local MySQL Workbench (Local Test Mode).'
);

module.exports = pool;
