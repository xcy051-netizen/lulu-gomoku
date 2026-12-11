interface CharacterProps {
  className?: string;
  piece?: "black" | "white";
  title?: string;
}

const CHARACTER = "/assets/lulu-cutout.png";
const PIECE_CHARACTER = "/assets/mascot-reference.jpg";

export function Character({ className = "", piece, title = "噜噜" }: CharacterProps) {
  if (piece) {
    return (
      <span className={"stone-piece stone-" + piece + " " + className} aria-label={title}>
        <span className="stone-face" style={{ backgroundImage: "url(" + PIECE_CHARACTER + ")" }} />
      </span>
    );
  }
  return <img className={"character-photo " + className} src={CHARACTER} alt={title} draggable={false} />;
}

export { CHARACTER };
