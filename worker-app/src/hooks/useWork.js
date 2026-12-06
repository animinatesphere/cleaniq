// Everything the Today and Jobs screens need: job offers (near home, or near where the cleaner is
// now), the cleaner's own jobs and their pay summary. Reloads when the screen is opened.
import { useCallback, useContext, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import axios from "axios";
import { AuthContext, API_URL } from "../context/AuthContext";
import { NotificationContext } from "../context/NotificationContext";

export default function useWork({ wallet: wantWallet = false } = {}) {
  const { workerInfo } = useContext(AuthContext);
  const notif = useContext(NotificationContext) || {};
  const [offers, setOffers] = useState([]);
  const [myJobs, setMyJobs] = useState([]);
  const [wallet, setWallet] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [near, setNearState] = useState(null);
  const nearRef = useRef(null);

  const load = useCallback(async () => {
    if (!workerInfo?.id) return;
    try {
      const [av, mine, w] = await Promise.all([
        axios.get(`${API_URL}/workers/jobs`, { params: { region: workerInfo.region, workerId: workerInfo.id, ...(nearRef.current ? { lat: nearRef.current.lat, lng: nearRef.current.lng } : {}) } }).catch(() => ({ data: [] })),
        axios.get(`${API_URL}/workers/jobs/my-jobs/${workerInfo.id}`).catch(() => ({ data: [] })),
        wantWallet ? axios.get(`${API_URL}/payments/wallet/${workerInfo.id}`).catch(() => ({ data: null })) : Promise.resolve({ data: null }),
      ]);
      setOffers((Array.isArray(av.data) ? av.data : []).filter((j) => !j.rejectedBy?.includes(workerInfo.id)));
      setMyJobs(Array.isArray(mine.data) ? mine.data : []);
      if (wantWallet) setWallet(w.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [workerInfo?.id, workerInfo?.region, wantWallet]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = () => { setRefreshing(true); load(); };
  const setNear = (p) => { nearRef.current = p; setNearState(p); load(); };

  const accept = async (job) => {
    const id = job._id || job.bookingId;
    await axios.post(`${API_URL}/workers/jobs/${id}/accept`, { workerId: workerInfo.id, workerName: `${workerInfo.firstName} ${workerInfo.lastName}` });
    notif.triggerNotificationUpdate?.();
    await load();
  };

  return { workerInfo, offers, myJobs, wallet, loading, refreshing, refresh, reload: load, near, setNear, accept, unread: notif.unreadCount || 0 };
}
