// First: defines the background task in global scope, needed on headless launches.
import './src/notifications/backgroundTask';

// Expo Router entry — must be imported last (routes live in src/app).
import 'expo-router/entry';
