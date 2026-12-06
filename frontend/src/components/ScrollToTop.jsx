import { useEffect } from "react";
import { useLocation } from "react-router-dom";

export default function ScrollToTop() {
  const { pathname } = useLocation();
  // Braces matter: window.scrollTo() returns a Promise in current Chrome,
  // and returning it from an effect makes React treat it as the cleanup
  // function — which then throws and unmounts the whole app on navigation.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
