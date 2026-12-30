// React Native has no Buffer. Remove it from the test realm so code that needs it fails here.
delete globalThis.Buffer;
