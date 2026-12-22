import "./HomeBox.css";

interface HomeBoxProps {
  title: string;
  description?: string;
  variant: "library" | "controllers" | "settings";
}

function HomeBox({
  title,
  description,
  variant,
}: HomeBoxProps) {
  return (
    <article className={`home-box ${variant}`}>
      <div className="tile-art" aria-hidden="true" />

      <div className="tile-content">
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
    </article>
  );
}

export default HomeBox;