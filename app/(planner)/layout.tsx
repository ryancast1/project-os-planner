import PlannerTabs from "./PlannerTabs";
import styles from "./layout.module.css";

export default function PlannerLayout({ children }: { children: React.ReactNode }) {
  return (
    <PlannerTabs>
      <div className={styles.viewport}>{children}</div>
    </PlannerTabs>
  );
}
