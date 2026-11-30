import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import BackToTop from "@/components/BackToTop";
import ScrollUnlockOnNavigation from "@/components/ScrollUnlockOnNavigation";

export const dynamic = "force-dynamic";

export default function SiteLayout({ children }) {
  return <><ScrollUnlockOnNavigation /><SiteHeader /><main id="main-content" tabIndex="-1">{children}</main><SiteFooter /><BackToTop /></>;
}
