// First: defines the background task in global scope, needed on headless launches.
import './src/notifications/backgroundTask';
// Android home-screen widget: headless render handler + redraw on card-code changes.
import './src/widget/register';

// Expo Router entry — must be imported last (routes live in src/app).
import 'expo-router/entry';
