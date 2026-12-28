const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

let queue = [];
let current = null;
let roomOpen = true;
let submissionsOpen = true;
let maxSongsPerGuest = 3;
let nextId = 1;

function publicState() {
  return { queue, current, roomOpen, submissionsOpen, maxSongsPerGuest };
}
function broadcast() { io.emit("state", publicState()); }
function videoId(input) {
  try {
    const u = new URL(input);
    if (u.hostname === "youtu.be") return u.pathname.slice(1).split("/")[0];
    if (u.hostname.endsWith("youtube.com") || u.hostname.endsWith("youtube-nocookie.com")) {
      if (u.pathname === "/watch") return u.searchParams.get("v");
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([^/?]+)/);
      if (m) return m[2];
    }
  } catch (_) {}
  return null;
}
function cleanText(value, max = 80) {
  return String(value || "").trim().replace(/[<>]/g, "").slice(0, max);
}

io.on("connection", socket => {
  socket.emit("state", publicState());

  socket.on("submit-song", data => {
    if (!roomOpen || !submissionsOpen) return socket.emit("notice", "ขณะนี้ปิดรับเพลงแล้วครับ");
    const guest = cleanText(data && data.guest, 30);
    const title = cleanText(data && data.title, 100);
    const id = videoId(data && data.url);
    if (!guest || !id) return socket.emit("notice", "กรุณาใส่ชื่อเล่นและลิงก์ YouTube ที่ถูกต้องครับ");
    const count = queue.filter(x => x.guest.toLowerCase() === guest.toLowerCase()).length
      + (current && current.guest.toLowerCase() === guest.toLowerCase() ? 1 : 0);
    if (count >= maxSongsPerGuest) return socket.emit("notice", "ส่งเพลงครบจำนวนที่กำหนดแล้วครับ");
    queue.push({ id: nextId++, videoId: id, guest, title: title || "เพลงที่ขอ", addedAt: Date.now() });
    socket.emit("notice", "เพิ่มเพลงเข้าคิวแล้วครับ 🎉");
    broadcast();
  });

  socket.on("admin-login", password => {
    if (ADMIN_PASSWORD && String(password) === ADMIN_PASSWORD) {
      socket.data.isAdmin = true;
      socket.emit("admin-auth", { ok: true });
    } else {
      socket.emit("admin-auth", { ok: false, message: "รหัสผ่านไม่ถูกต้อง หรือยังไม่ได้ตั้งค่า ADMIN_PASSWORD" });
    }
  });

  socket.on("admin-action", action => {
    if (!socket.data.isAdmin) return socket.emit("notice", "กรุณาเข้าสู่ระบบเจ้าภาพก่อนครับ");
    if (!action || typeof action !== "object") return;
    if (action.type === "play-next") {
      if (queue.length) current = queue.shift();
    } else if (action.type === "set-current") {
      const index = queue.findIndex(x => x.id === Number(action.id));
      if (index >= 0) current = queue.splice(index, 1)[0];
    } else if (action.type === "remove") {
      queue = queue.filter(x => x.id !== Number(action.id));
    } else if (action.type === "move" && ["up", "down"].includes(action.direction)) {
      const index = queue.findIndex(x => x.id === Number(action.id));
      const target = index + (action.direction === "up" ? -1 : 1);
      if (index >= 0 && target >= 0 && target < queue.length) {
        [queue[index], queue[target]] = [queue[target], queue[index]];
      }
    } else if (action.type === "clear-queue") {
      queue = [];
    } else if (action.type === "finish-current") {
      current = null;
    } else if (action.type === "toggle-submissions") {
      submissionsOpen = !submissionsOpen;
    } else if (action.type === "toggle-room") {
      roomOpen = !roomOpen;
      if (!roomOpen) submissionsOpen = false;
    } else if (action.type === "song-limit") {
      maxSongsPerGuest = Math.max(1, Math.min(10, Number(action.value) || 3));
    }
    broadcast();
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`Karaoke server listening on ${PORT}`));
