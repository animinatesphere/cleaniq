// Where customers get the Cleaniq Services app. The QR code (and anything printed) points to
// www.cleaniqservices.com/app, which sends each phone to the right place, so printed codes never
// need changing: only these links do.
export const CUSTOMER_IOS = "https://apps.apple.com/gb/app/cleaniq-services/id6787302038";
// Google Play: Android phones go straight here (the app file below is only a fallback).
export const CUSTOMER_PLAY = "https://play.google.com/store/apps/details?id=com.cleaniq.customer";
// The cleaners' app (Cleaniq Services Pro) on Google Play.
export const WORKER_PLAY = "https://play.google.com/store/apps/details?id=com.cleaniq.worker";
// Old Android app file, used only if CUSTOMER_PLAY is ever emptied.
export const CUSTOMER_APK = "https://expo.dev/artifacts/eas/yUF7N6zJ9lCSOwooWtkD7nZjaRD5jBnaihsb7UOgF1A.apk";
