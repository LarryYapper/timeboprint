import { useEffect } from 'react';
import { usePlanner } from './store/usePlanner';
import { Planner } from './ui/Planner';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  const openDate = usePlanner((s) => s.openDate);
  useEffect(() => { openDate(today()); }, [openDate]);
  return <Planner />;
}
