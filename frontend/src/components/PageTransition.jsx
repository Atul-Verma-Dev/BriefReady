import { motion } from "framer-motion";
import { cn } from "../lib/utils";

export default function PageTransition({ children, className = "" }) {
  return (
    <motion.main
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className={cn("min-h-dvh", className)}
    >
      {children}
    </motion.main>
  );
}
