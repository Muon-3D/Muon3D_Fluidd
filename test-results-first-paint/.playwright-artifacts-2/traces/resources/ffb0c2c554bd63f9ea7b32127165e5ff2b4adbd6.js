export function visibleInterval(fn, ms) {
  let missed = false;
  const timer = window.setInterval(() => {
    if (document.visibilityState === "hidden") {
      missed = true;
      return;
    }
    fn();
  }, ms);
  const onVisible = () => {
    if (document.visibilityState === "hidden" || !missed) return;
    missed = false;
    fn();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbInZpc2libGUtaW50ZXJ2YWwudHMiXSwic291cmNlc0NvbnRlbnQiOlsiLyoqXG4gKiBzZXRJbnRlcnZhbCBmb3IgYmFja2dyb3VuZCByZWZyZXNoZXM6IGEgdGFiIG5vYm9keSBpcyBsb29raW5nIGF0IHNraXBzIGl0c1xuICogdHVybnMgaW5zdGVhZCBvZiBhc2tpbmcgdGhlIHByaW50ZXIgb3IgdGhlIGNsb3VkLCBhbmQgcmVmcmVzaGVzIG9uY2Ugb25cbiAqIHJldHVybiBpZiBpdCBtaXNzZWQgYW55LiBSZXR1cm5zIGEgZnVuY3Rpb24gdGhhdCBzdG9wcyBpdC5cbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIHZpc2libGVJbnRlcnZhbCAoZm46ICgpID0+IHZvaWQsIG1zOiBudW1iZXIpOiAoKSA9PiB2b2lkIHtcbiAgbGV0IG1pc3NlZCA9IGZhbHNlXG4gIGNvbnN0IHRpbWVyID0gd2luZG93LnNldEludGVydmFsKCgpID0+IHtcbiAgICBpZiAoZG9jdW1lbnQudmlzaWJpbGl0eVN0YXRlID09PSAnaGlkZGVuJykge1xuICAgICAgbWlzc2VkID0gdHJ1ZVxuICAgICAgcmV0dXJuXG4gICAgfVxuICAgIGZuKClcbiAgfSwgbXMpXG4gIGNvbnN0IG9uVmlzaWJsZSA9ICgpID0+IHtcbiAgICBpZiAoZG9jdW1lbnQudmlzaWJpbGl0eVN0YXRlID09PSAnaGlkZGVuJyB8fCAhbWlzc2VkKSByZXR1cm5cbiAgICBtaXNzZWQgPSBmYWxzZVxuICAgIGZuKClcbiAgfVxuICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCd2aXNpYmlsaXR5Y2hhbmdlJywgb25WaXNpYmxlKVxuICByZXR1cm4gKCkgPT4ge1xuICAgIHdpbmRvdy5jbGVhckludGVydmFsKHRpbWVyKVxuICAgIGRvY3VtZW50LnJlbW92ZUV2ZW50TGlzdGVuZXIoJ3Zpc2liaWxpdHljaGFuZ2UnLCBvblZpc2libGUpXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBS08sZ0JBQVMsZ0JBQWlCLElBQWdCLElBQXdCO0FBQ3ZFLE1BQUksU0FBUztBQUNiLFFBQU0sUUFBUSxPQUFPLFlBQVksTUFBTTtBQUNyQyxRQUFJLFNBQVMsb0JBQW9CLFVBQVU7QUFDekMsZUFBUztBQUNUO0FBQUEsSUFDRjtBQUNBLE9BQUc7QUFBQSxFQUNMLEdBQUcsRUFBRTtBQUNMLFFBQU0sWUFBWSxNQUFNO0FBQ3RCLFFBQUksU0FBUyxvQkFBb0IsWUFBWSxDQUFDLE9BQVE7QUFDdEQsYUFBUztBQUNULE9BQUc7QUFBQSxFQUNMO0FBQ0EsV0FBUyxpQkFBaUIsb0JBQW9CLFNBQVM7QUFDdkQsU0FBTyxNQUFNO0FBQ1gsV0FBTyxjQUFjLEtBQUs7QUFDMUIsYUFBUyxvQkFBb0Isb0JBQW9CLFNBQVM7QUFBQSxFQUM1RDtBQUNGOyIsIm5hbWVzIjpbXX0=