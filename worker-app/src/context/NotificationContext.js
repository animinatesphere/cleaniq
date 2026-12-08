import React, { createContext, useState, useEffect, useCallback, useRef } from "react";
import notificationService from "../utils/notificationService";

export const NotificationContext = createContext();

// Unread count + a counter screens watch to reload their list. Uses the notification service's
// checks (one request every 15 seconds) instead of asking the server again on its own.
export const NotificationProvider = ({ children, workerInfo }) => {
  const [notificationUpdate, setNotificationUpdate] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const lastSig = useRef("");

  useEffect(() => {
    if (!workerInfo?.id) return undefined;
    return notificationService.subscribe((list) => {
      setUnreadCount(list.filter((n) => !n.isRead).length);
      // Only tell screens to reload when something actually changed.
      const sig = list.map((n) => `${n._id}:${n.isRead ? 1 : 0}`).join(",");
      if (sig !== lastSig.current) {
        lastSig.current = sig;
        setNotificationUpdate((prev) => prev + 1);
      }
    });
  }, [workerInfo?.id]);

  const triggerNotificationUpdate = useCallback(() => {
    setNotificationUpdate((prev) => prev + 1);
    notificationService.refresh();
  }, []);

  return (
    <NotificationContext.Provider value={{ unreadCount, triggerNotificationUpdate, notificationUpdate }}>
      {children}
    </NotificationContext.Provider>
  );
};
