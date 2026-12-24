import "./HomeBox.css";

interface HomeBoxProps {
  onClick?: () => void;
  title: string;
  description?: string;
  variant: "library" | "controllers" | "settings";
}

function HomeBox({
  onClick,
  title,
  description,
  variant,
}: HomeBoxProps) {
  return (
    <article className={`home-box ${variant}`}>
      <div className="tile-art" aria-hidden="true" />

      <div className="tile-content">
        <h2>{onClick ? <button type="button" className="tile-button" onClick={onClick}>{title}</button> : title}</h2>
        {description && <p>{description}</p>}
      </div>
    </article>
  );
}

export default HomeBox;