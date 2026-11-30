"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

export default function ScrollUnlockOnNavigation() {
  const pathname = usePathname();

  useEffect(() => {
    const unlockScroll = () => {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
    };

    unlockScroll();
    return unlockScroll;
  }, [pathname]);

  return null;
}
