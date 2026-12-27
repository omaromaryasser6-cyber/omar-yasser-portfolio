/**
 * Keeps only one video playing at a time across previews and the modal.
 * Every <video> registers itself on mount and unregisters on unmount.
 */
const videos = new Set();

export function registerVideo(video) {
  if (video) videos.add(video);
}

export function unregisterVideo(video) {
  if (video) videos.delete(video);
}

export function pauseOtherVideos(current) {
  videos.forEach((video) => {
    if (video !== current && !video.paused) {
      video.pause();
    }
  });
}

export function pauseAllVideos() {
  videos.forEach((video) => {
    if (!video.paused) video.pause();
  });
}
