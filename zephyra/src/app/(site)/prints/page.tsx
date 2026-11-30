import FinalGallery from "../FinalGallery";

/** The prints page. It shows the photos uploaded to "Prints" in admin, and "Coming soon" until there are some. */
export default function Prints() {
  return (
    <FinalGallery
      collection="prints"
      empty={
        <section className="fpage center">
          <h1>Prints</h1>
          <p>Coming soon</p>
        </section>
      }
    />
  );
}
