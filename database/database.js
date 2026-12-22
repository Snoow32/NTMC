const fs = require("fs");
const path = require("path");

const Database =
  require("better-sqlite3");


const dbPath =
  path.join(
    __dirname,
    "bot.db",
  );


const schemaPath =
  path.join(
    __dirname,
    "schema.sql",
  );


const db =
  new Database(
    dbPath,
    {
      timeout: 5000,
    },
  );


// ==================================================
// WAL
//
// Melhora o comportamento de leitura/escrita
// concorrente do SQLite.
// ==================================================

db.pragma(
  "journal_mode = WAL",
);


// ==================================================
// FOREIGN KEYS
//
// Necessário para ON DELETE CASCADE funcionar.
// ==================================================

db.pragma(
  "foreign_keys = ON",
);


// ==================================================
// BUSY TIMEOUT
//
// Se alguma escrita estiver ocupando o banco,
// aguarda alguns segundos antes de falhar.
// ==================================================

db.pragma(
  "busy_timeout = 5000",
);


// ==================================================
// CARREGA O SCHEMA
// ==================================================

const schema =
  fs.readFileSync(
    schemaPath,
    "utf8",
  );


// ==================================================
// CRIA AS TABELAS
//
// Como usamos:
// CREATE TABLE IF NOT EXISTS
//
// isso pode executar em todo início do bot.
// ==================================================

db.exec(
  schema,
);


module.exports =
  db;