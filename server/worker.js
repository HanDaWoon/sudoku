import { DurableObject } from "cloudflare:workers";
import templates from "./templates.json";

const DAY = 86400000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const json = (data, status = 200) => Response.json(data, {status, headers: {"Cache-Control": "no-store"}});
const error = (message, status) => json({message}, status);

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
    if (request.method !== "POST" || !["/api/start","/api/finish"].includes(path)) {
      return error("요청 주소를 확인해 주세요.", 404);
    }
    if (!request.headers.get("Content-Type")?.startsWith("application/json")) return error("JSON 요청이 필요합니다.", 415);
    let body;
    try { body = await request.json(); } catch { return error("요청을 읽을 수 없습니다.", 400); }
    if (!body || typeof body !== "object") return error("입력값을 확인해 주세요.", 400);
    return path === "/api/start" ? this.start(body) : this.finish(body);
  }

  start({player, name, level}) {
    if (!uuid.test(player) || typeof name !== "string" || !name.trim() || [...name.trim()].length > 16 ||
        /[\u0000-\u001f\u007f]/u.test(name) || ![0,1,2].includes(level)) return error("닉네임과 난이도를 확인해 주세요.", 400);
    const started = Date.now(), id = crypto.randomUUID();
    const [givens, solution] = puzzle(level);
    this.sql.exec("DELETE FROM runs WHERE started < ?", started - DAY);
    this.sql.exec("INSERT INTO runs(id,player,name,level,solution,started) VALUES(?,?,?,?,?,?)",
      id, player, name.trim(), level, solution.join(""), started);
    return json({id, started, givens}, 201);
  }

  finish({id, values}) {
    if (!uuid.test(id) || !Array.isArray(values) || values.length !== 81 ||
        !values.every(n => Number.isInteger(n) && n >= 1 && n <= 9)) return error("완성된 보드를 제출해 주세요.", 400);
    const run = this.sql.exec("SELECT * FROM runs WHERE id = ?", id).toArray()[0];
    const now = Date.now();
    if (!run || now - run.started > DAY) return error("도전 시간이 만료됐어요. 새 도전을 시작해 주세요.", 410);
    if (values.join("") !== run.solution) return error("정답을 다시 확인해 주세요.", 422);
    if (run.points !== null) return json({points:run.points, seconds:run.seconds});
    const seconds = Math.max(1, Math.ceil((now - run.started) / 1000));
    const base = 1000 * (run.level + 1);
    const points = base + Math.floor(base * 600 / (600 + seconds));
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
