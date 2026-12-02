"use client";

import { useEffect, useRef, useState } from "react";

const GROUPS: { label: string; icon: string; emojis: string[] }[] = [
  { label: "Smileys", icon: "😊", emojis: "😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 😏 😎 🤩 🥳 😴 😢 😭 😤 😱 🥺 😬 🙄 😮‍💨 🤍".split(" ") },
  { label: "People", icon: "👋", emojis: "👋 🤚 🖐️ ✋ 👌 🤌 ✌️ 🤞 🤟 🤘 👍 👎 👏 🙌 🤝 🙏 💪 ✍️ 💅 🫶 👀 🧠 👣 👩‍🎨 📸 🧑‍💻 💃 🕺".split(" ") },
  { label: "Nature", icon: "🌿", emojis: "🌸 🌺 🌻 🌼 🌷 🌹 🥀 🌿 🍀 🍃 🍂 🍁 🌱 🌳 🌲 🌴 🌵 🌾 🌊 🏔️ 🌋 🏜️ 🏝️ 🌅 🌄 🌈 ☀️ 🌤️ ⛅ ☁️ 🌧️ ⛈️ ❄️ 🌙 ⭐ ✨ 🌟 💫 🔥 🦋 🐝 🐞 🐦 🦉 🦢 🐶 🐱 🦊 🐻 🐼 🐢 🐠".split(" ") },
  { label: "Food", icon: "☕", emojis: "☕ 🍵 🥐 🍞 🧀 🍳 🥞 🍓 🍒 🍑 🍋 🍉 🍇 🍎 🥑 🌮 🍕 🍜 🍣 🍰 🍪 🍫 🍷 🍸 🥂".split(" ") },
  { label: "Travel", icon: "✈️", emojis: "✈️ 🚗 🚲 🚂 ⛵ 🗺️ 🧭 🏕️ ⛺ 🏠 🏙️ 🌆 🌃 🌉 🗼 🏛️ ⛰️ 🏖️ 🎡 📍 🌍 🌎 🌏".split(" ") },
  { label: "Objects", icon: "📷", emojis: "📷 📸 🎞️ 🎥 🔭 🖼️ 🎨 🖌️ ✏️ 📖 📚 💌 ✉️ 💡 🕯️ 🎧 🎵 🎶 🎁 🎉 🎈 🔑 💎 🪞 🧿".split(" ") },
  { label: "Symbols", icon: "❤️", emojis: "❤️ 🧡 💛 💚 💙 💜 🖤 🤎 🤍 💖 💕 💗 💓 💞 💘 ✔️ ✅ ❌ ➕ ➡️ ⬆️ ♾️ ☮️ ✌️ 🕊️ ⚡ 💥 💭 🔔".split(" ") },
];

/** A small emoji picker. Calls onPick with the chosen emoji; the parent decides where it goes. */
export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    // Capture phase + stopPropagation so Escape closes the picker, not the whole dialog behind it.
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc, true); };
  }, [open]);

  return (
    <div className="adm-emoji" ref={box}>
      <button type="button" className="adm-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog" title="Insert emoji">
        <span aria-hidden>😊</span> Emoji
      </button>
      {open && (
        <div className="adm-emoji-pop" role="dialog" aria-label="Emoji picker">
          <div className="adm-emoji-tabs" role="tablist">
            {GROUPS.map((g, i) => (
              <button key={g.label} type="button" role="tab" aria-selected={i === group} aria-label={g.label} title={g.label} className={i === group ? "on" : ""} onClick={() => setGroup(i)}>
                {g.icon}
              </button>
            ))}
          </div>
          <div className="adm-emoji-grid">
            {GROUPS[group].emojis.map((em) => (
              <button key={em} type="button" onClick={() => onPick(em)} aria-label={em}>{em}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
