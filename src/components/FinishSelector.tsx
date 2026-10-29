"use client";
import { useState } from "react";
import Link from "next/link";
const finishes = [
  { name: "הטבעת פויל", title: "הפרט הקטן שתופס את האור.", text: "נגיעה מתכתית בזהב או בכסף על הזמנה, כרטיס ביקור או אריזה. בוחרים יחד את הנייר והגימור שמתאימים לעיצוב." },
  { name: "הבלטה", title: "עיצוב שאפשר גם להרגיש.", text: "אות, צורה או לוגו שמקבלים עומק על הנייר. הבלטה יוצרת נוכחות גם כשהעיצוב נשאר שקט ומדויק." },
  { name: "סופט־טאץ׳", title: "מראה נקי. מגע קטיפתי.", text: "למינציה במגע רך שנותנת לכרטיסי ביקור ולחומרי שיווק תחושה אחרת ביד. נשמח להתאים אותה למוצר שלכם." },
];
export default function FinishSelector() {
  const [selected, setSelected] = useState(0);
  const finish = finishes[selected];
  return <div className="dr-finish-selector">
    <div className="dr-finish-options" role="group" aria-label="בחירת גימור להיכרות">{finishes.map((item, i) => <button key={item.name} type="button" aria-pressed={selected === i} onClick={() => setSelected(i)}>{item.name}</button>)}</div>
    <div className="dr-finish-description" aria-live="polite" aria-atomic="true"><h3>{finish.title}</h3><p>{finish.text}</p></div>
    <Link className="dr-text-link" href={`/quote?spec=${encodeURIComponent(finish.name)}`}>בקשו הצעה עם הגימור הזה <svg className="dr-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7" /></svg></Link>
  </div>;
}
