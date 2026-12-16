import { UpdatePrompt } from "./ui/update-prompt";

// Placeholder shell; the milestone 1 screens (T4) replace the body.
export function App() {
  return (
    <main>
      <h1>Bench</h1>
      <p>Hockey game tracker — setup complete.</p>
      {/* T4 passes gameLive so updates are held until Final (D17). */}
      <UpdatePrompt gameLive={false} />
    </main>
  );
}
