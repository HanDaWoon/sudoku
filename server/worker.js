import { DurableObject } from "cloudflare:workers";
import "../public/stages.js";
import templates from "./templates.json";

const DAY = 86400000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const json = (data, status = 200) => Response.json(data, {status, headers: {"Cache-Control": "no-store"}});
const error = (message, status) => json({message}, status);

function validName(name) {
  return typeof name === "string" && name.trim().length > 0 && [...name.trim()].length <= 16 &&
    !/[\u0000-\u001f\u007f]/u.test(name);
}

function shuffle(values) {
  const items = [...values];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// Sudoku symmetries preserve the uniqueness of each template's solution.
function puzzle(level) {
  const band = [0, 1, 2];
  const order = () => shuffle(band).flatMap(group => shuffle(band).map(k => group * 3 + k));
  const rows = order(), columns = order(), transpose = Math.random() < 0.5;
  const digits = [0, ...shuffle([1,2,3,4,5,6,7,8,9])];
  const pool = templates[level];
  return pool[Math.floor(Math.random() * pool.length)].map(grid =>
    rows.flatMap(r => columns.map(c => digits[grid[transpose ? c * 9 + r : r * 9 + c]]))
  );
}

export class Rankings extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, player TEXT NOT NULL, name TEXT NOT NULL, level INTEGER NOT NULL,
      solution TEXT NOT NULL, started INTEGER NOT NULL, points INTEGER, seconds INTEGER
    );
    CREATE TABLE IF NOT EXISTS mistakes (
      run TEXT NOT NULL, event TEXT NOT NULL, cell INTEGER NOT NULL, digit INTEGER NOT NULL,
      PRIMARY KEY(run,event), FOREIGN KEY(run) REFERENCES runs(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS pauses (
      run TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE, since INTEGER, total INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS stage_best (
      player TEXT PRIMARY KEY, name TEXT NOT NULL, stage INTEGER NOT NULL, reached INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS stage_order ON stage_best(stage DESC, reached, player);
    CREATE TABLE IF NOT EXISTS profiles (player TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS run_player ON runs(player);
    CREATE INDEX IF NOT EXISTS run_age ON runs(started);
    CREATE TABLE IF NOT EXISTS best (
      player TEXT PRIMARY KEY, name TEXT NOT NULL, level INTEGER NOT NULL,
      points INTEGER NOT NULL, seconds INTEGER NOT NULL, finished INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ranking ON best(points DESC, seconds, finished, player);`);
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/api/ranking" && request.method === "GET") {
      return json({entries: this.sql.exec(`SELECT name, level, points, seconds FROM best
        ORDER BY points DESC, seconds, finished, player LIMIT 20`).toArray()});
    }
    if (request.method !== "POST" || !["/api/standings","/api/stage-finish","/api/rename","/api/start","/api/pause","/api/attempt","/api/finish"].includes(path)) {
      return error("요청 주소를 확인해 주세요.", 404);
    }
    if (!request.headers.get("Content-Type")?.startsWith("application/json")) return error("JSON 요청이 필요합니다.", 415);
    let body;
    try { body = await request.json(); } catch { return error("요청을 읽을 수 없습니다.", 400); }
    if (!body || typeof body !== "object") return error("입력값을 확인해 주세요.", 400);
    if (path === "/api/standings") return this.standings(body);
    if (path === "/api/stage-finish") return this.finishStage(body);
    if (path === "/api/pause") return this.pause(body);
    if (path === "/api/rename") return this.rename(body);
    if (path === "/api/attempt") return this.attempt(body);
    return path === "/api/start" ? this.start(body) : this.finish(body);
  }

  standings({mode, player}) {
    if (!uuid.test(player) || !["rank","stage"].includes(mode)) return error("순위 요청을 확인해 주세요.", 400);
    const source = mode === "rank"
      ? "SELECT *, ROW_NUMBER() OVER (ORDER BY points DESC, seconds, finished, player) AS position FROM best"
      : "SELECT *, RANK() OVER (ORDER BY stage DESC) AS position FROM stage_best";
    const order = mode === "rank" ? "position" : "position, reached, player";
    const columns = mode === "rank" ? "points, seconds, level" : "stage";
    const entries = this.sql.exec(`WITH ranked AS (${source}) SELECT name, ${columns}, position
      FROM ranked ORDER BY ${order} LIMIT 20`).toArray();
    const mine = this.sql.exec(`WITH ranked AS (${source}) SELECT name, ${columns}, position
      FROM ranked WHERE player=?`, player).toArray()[0] ?? null;
    return json({entries,mine});
  }

  finishStage({player, name, stage, values}) {
    if (!uuid.test(player) || !validName(name) || !Number.isInteger(stage) || stage < 1 ||
        stage > globalThis.SudokuStages.length || !Array.isArray(values) || values.length !== 81 ||
        !values.every(n => Number.isInteger(n) && n >= 1 && n <= 9)) return error("레벨 기록을 확인해 주세요.", 400);
    if (values.join("") !== globalThis.SudokuStages[stage-1][1]) return error("레벨 정답을 확인해 주세요.", 422);
    const profile = this.sql.exec("SELECT name FROM profiles WHERE player=?", player).toArray()[0];
    this.sql.exec(`INSERT INTO stage_best(player,name,stage,reached) VALUES(?,?,?,?)
      ON CONFLICT(player) DO UPDATE SET name=excluded.name, stage=excluded.stage, reached=excluded.reached
      WHERE excluded.stage > stage_best.stage`, player, profile?.name ?? name.trim(), stage, Date.now());
    return json({saved:true});
  }

  rename({player, name}) {
    if (!uuid.test(player) || !validName(name)) return error("닉네임은 1~16자로 입력해 주세요.", 400);
    name = name.trim();
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("INSERT INTO profiles(player,name) VALUES(?,?) ON CONFLICT(player) DO UPDATE SET name=excluded.name", player, name);
      this.sql.exec("UPDATE stage_best SET name=? WHERE player=?", name, player);
      this.sql.exec("UPDATE best SET name=? WHERE player=?", name, player);
      this.sql.exec("UPDATE runs SET name=? WHERE player=? AND points IS NULL", name, player);
    });
    return json({name});
  }

  start({player, name, level}) {
    if (!uuid.test(player) || !validName(name) || ![0,1,2,3].includes(level)) return error("닉네임과 난이도를 확인해 주세요.", 400);
    const saved = this.sql.exec("SELECT name FROM profiles WHERE player=?", player).toArray()[0];
    name = saved?.name ?? name.trim();
    const started = Date.now(), id = crypto.randomUUID();
    const [givens, solution] = puzzle(level);
    this.sql.exec("DELETE FROM runs WHERE started < ?", started - DAY);
    this.sql.exec("INSERT INTO runs(id,player,name,level,solution,started) VALUES(?,?,?,?,?,?)",
      id, player, name.trim(), level, solution.join(""), started);
    return json({id, started, givens}, 201);
  }

  pause({id, paused}) {
    if (!uuid.test(id) || typeof paused !== "boolean") return error("일시정지 요청을 확인해 주세요.", 400);
    const now = Date.now();
    const run = this.sql.exec("SELECT started, points FROM runs WHERE id=?", id).toArray()[0];
    if (!run || now-run.started > DAY) return error("랭킹 도전이 만료됐어요.", 410);
    if (run.points !== null) return error("이미 완료된 도전입니다.", 409);
    if (paused) {
      this.sql.exec(`INSERT INTO pauses(run,since) VALUES(?,?)
        ON CONFLICT(run) DO UPDATE SET since=excluded.since WHERE pauses.since IS NULL`, id, now);
    } else {
      this.sql.exec("UPDATE pauses SET total=total+?-since, since=NULL WHERE run=? AND since IS NOT NULL", now, id);
    }
    const timer = this.sql.exec("SELECT since,total FROM pauses WHERE run=?", id).toArray()[0];
    return json({elapsed:(timer?.since ?? now)-run.started-(timer?.total ?? 0)});
  }

  mistakeCount(id) {
    return this.sql.exec("SELECT COUNT(*) AS total FROM mistakes WHERE run=?", id).one().total;
  }

  attempt({id, event, cell, digit}) {
    if (!uuid.test(id) || !uuid.test(event) || !Number.isInteger(cell) || cell < 0 || cell > 80 ||
        !Number.isInteger(digit) || digit < 1 || digit > 9) return error("숫자 입력을 확인해 주세요.", 400);
    const run = this.sql.exec("SELECT solution, started, points FROM runs WHERE id=?", id).toArray()[0];
    if (!run || Date.now() - run.started > DAY) return error("랭킹 도전이 만료됐어요.", 410);
    if (run.points !== null) return error("이미 완료된 도전입니다.", 409);
    const correct = Number(run.solution[cell]) === digit;
    if (!correct) {
      this.sql.exec("INSERT OR IGNORE INTO mistakes(run,event,cell,digit) VALUES(?,?,?,?)", id, event, cell, digit);
      const stored = this.sql.exec("SELECT cell,digit FROM mistakes WHERE run=? AND event=?", id, event).one();
      if (stored.cell !== cell || stored.digit !== digit) return error("이미 처리된 입력입니다.", 409);
    }
    return json({correct, mistakes:this.mistakeCount(id)});
  }

  finish({id, values}) {
    if (!uuid.test(id) || !Array.isArray(values) || values.length !== 81 ||
        !values.every(n => Number.isInteger(n) && n >= 1 && n <= 9)) return error("완성된 보드를 제출해 주세요.", 400);
    const run = this.sql.exec("SELECT * FROM runs WHERE id = ?", id).toArray()[0];
    const now = Date.now();
    if (!run || now - run.started > DAY) return error("도전 시간이 만료됐어요. 새 도전을 시작해 주세요.", 410);
    if (values.join("") !== run.solution) return error("정답을 다시 확인해 주세요.", 422);
    if (run.points !== null) return json({points:run.points, seconds:run.seconds});
    const pause = this.sql.exec("SELECT since,total FROM pauses WHERE run=?", id).toArray()[0];
    if (pause?.since != null) return error("게임을 재개한 후 제출해 주세요.", 409);
    const seconds = Math.max(1, Math.ceil((now - run.started - (pause?.total ?? 0)) / 1000));
    const base = [1000,2000,3000,500][run.level];
    const points = Math.max(0, base + Math.floor(base * 600 / (600 + seconds)) - 100 * this.mistakeCount(id));
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE runs SET points=?, seconds=? WHERE id=?", points, seconds, id);
      this.sql.exec(`INSERT INTO best(player,name,level,points,seconds,finished) VALUES(?,?,?,?,?,?)
        ON CONFLICT(player) DO UPDATE SET name=excluded.name, level=excluded.level,
        points=excluded.points, seconds=excluded.seconds, finished=excluded.finished
        WHERE excluded.points > best.points OR (excluded.points = best.points AND excluded.seconds < best.seconds)`,
        run.player, run.name, run.level, points, seconds, now);
    });
    return json({points, seconds});
  }
}

export default {
  fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith("/api/")) return new Response("Not found", {status:404});
    return env.RANKINGS.getByName("global").fetch(request);
  }
};
