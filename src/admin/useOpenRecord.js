// Which record is open on a side page, kept in the link (?id=…) so refresh, Back and shared links work.
import { useSearchParams } from "react-router-dom";

export default function useOpenRecord(items, idOf = (x) => x._id) {
  const [params, setParams] = useSearchParams();
  const id = params.get("id");
  const record = id ? items.find((x) => String(idOf(x)) === id) || null : null;
  const open = (x) => {
    if (!x) return;
    setParams({ id: String(idOf(x)) });
    document.querySelector(".adm-main")?.scrollTo({ top: 0 });
  };
  return { record, open, close: () => setParams({}) };
}
