/** Icône en couleur d'une page : un fichier par page, au nom de la page, dans public/pictos. */
export function Picto({ vue }: { vue: string }) {
  return <img className="picto" src={`/pictos/${vue}.svg`} alt="" width={32} height={32} />;
}
