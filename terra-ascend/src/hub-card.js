import { CoverScene } from './landscape.js';

const canvas = document.querySelector('.terra-banner-art');
if (canvas) {
  const scene = new CoverScene(canvas);
  let frame = 0;
  function animate(time) {
    scene.draw(time / 1000);
    frame = requestAnimationFrame(animate);
  }
  scene.draw(0);
  if (scene.motion) {
    new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (entry.isIntersecting) frame = requestAnimationFrame(animate);
    }).observe(canvas);
  }
}
