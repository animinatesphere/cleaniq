// Services page. Its sections are blocks listed in src/content/pages/services.json, built and edited
// with drag and drop in /content-admin. The service list is live from the booking system
// (src/blocks/ServicesBlocks.jsx).
import { Helmet } from "react-helmet-async";
import PageBlocks from "../blocks/PageBlocks";
import { SERVICES_BLOCKS } from "../blocks/ServicesBlocks";
import servicesPage from "../content/pages/services.json";
import { usePageContent } from "../utils/siteContent";

const SCHEMA = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "LocalBusiness", name: "Cleaniq Services", url: "https://www.cleaniqservices.com" },
    { "@type": "Service", name: "Standard Regular Cleaning", description: "One-off, weekly, every 2 weeks or every month house cleaning." },
    { "@type": "Service", name: "Deep Clean", description: "One-off, monthly or every 3 months deep cleaning." },
    { "@type": "Service", name: "Airbnb Clean", description: "Recurring cleans between your guests, with linen and towel change." },
    { "@type": "Service", name: "Office Cleaning", description: "Recurring office cleaning: book online or ask for a quote." },
  ],
});

const Services = () => {
  const page = usePageContent("page:services", servicesPage) || { content: [] };
  const seo = page.root?.props || {};
  return (
    <div className="pt-42 pb-20 bg-slate-50 min-h-screen overflow-x-hidden">
      <Helmet>
        <title>{seo.title}</title>
        <meta name="description" content={seo.description} />
        <link rel="canonical" href="https://www.cleaniqservices.com/services" />
        <meta property="og:title" content={seo.shareTitle || seo.title} />
        <meta property="og:description" content={seo.shareDescription || seo.description} />
        <script type="application/ld+json">{SCHEMA}</script>
      </Helmet>
      <PageBlocks data={page} blocks={SERVICES_BLOCKS} />
    </div>
  );
};

export default Services;
