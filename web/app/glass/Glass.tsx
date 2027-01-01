import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";

// Adapted from Magic UI Shine Border (MIT, see MagicUI-LICENSE.txt).
export function ShineBorder() {
  return (
    <span
      aria-hidden
      className="glint"
      style={{
        backgroundImage:
          "radial-gradient(transparent,transparent,#d4c6ff,#88e8ff,transparent,transparent)",
        backgroundSize: "300% 300%",
        mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
        WebkitMaskComposite: "xor",
        maskComposite: "exclude",
        padding: 1,
      }}
    />
  );
}
export function Panel({
  children,
  name,
}: {
  children: ReactNode;
  name: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      className={"pane " + name}
      initial={false}
      whileInView={{ opacity: 1 }}
      onPointerMove={(e) => {
        if (
          reduce ||
          !matchMedia("(hover:hover) and (min-width:960px)").matches
        )
          return;
        const el = e.currentTarget,
          r = el.getBoundingClientRect(),
          x = e.clientX - r.left,
          y = e.clientY - r.top;
        el.style.setProperty("--spot", x + "px " + y + "px");
        el.style.transform =
          "perspective(1200px) rotateY(" +
          (x / r.width - 0.5) * 1.6 +
          "deg) rotateX(" +
          (0.5 - y / r.height) * 1.6 +
          "deg)";
      }}
      onPointerLeave={(e) => {
        e.currentTarget.style.transform = "";
        e.currentTarget.style.removeProperty("--spot");
      }}
    >
      {children}
    </motion.section>
  );
}
export function Typed({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const [n, set] = useState(0);
  useEffect(() => {
    if (reduced) return;
    let i = 0;
    const id = setInterval(() => {
      set(++i);
      if (i >= text.length) clearInterval(id);
    }, 17);
    return () => clearInterval(id);
  }, [text, reduced]);
  return (
    <span aria-label={text}>
      <span aria-hidden>{reduced ? text : text.slice(0, n)}</span>
    </span>
  );
}
export function Wave() {
  return (
    <svg
      className="wave"
      viewBox="0 0 360 104"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="thread">
          <stop stopColor="#887aff" />
          <stop offset=".48" stopColor="#eccbff" />
          <stop offset="1" stopColor="#59dfff" />
        </linearGradient>
      </defs>
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          d={`M-10 ${43 + i} C90 ${-82 + i * 5},132 ${166 - i * 4},222 ${50 + i} S324 ${-21 + i * 3},380 ${32 + i * 2}`}
          stroke="url(#thread)"
          strokeOpacity=".65"
          fill="none"
          strokeWidth=".7"
        />
      ))}
    </svg>
  );
}
