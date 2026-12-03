/* Skylab · sky3d.js — fixed full-screen Three.js atmosphere behind the app (load order: last).
   Classic script, shared global scope. Reads live weather from the global `data`/`place` and the
   active section from the global `tab`. Non-interactive (pointer-events:none, z-index:-1) so every
   existing button, tab, °C/°F toggle and Leaflet map keeps working. Loads Three.js (r128, global
   THREE) + GSAP/ScrollTrigger from a CSP-allowed CDN; on low-power devices or any failure it falls
   back to the existing CSS gradient + aurora (html.sky3d-off). */
(function(){
  'use strict';
  if (window.Sky3D && window.Sky3D.__ready) return;

  var state = { progress:0, mood:0, targetMood:0, windDir:0, windSpeed:0, pressure:1013, temp:15, swell:0.3, t:0 };
  var renderer, scene, camera, globe, atmo, particles, windGroup, isobars, wave, waveBase, dirLight, ambLight, clock;
  var raf = null, running = false, started = false, canvas = null, frame = 0;

  function isMobile(){ return /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (window.matchMedia && matchMedia('(pointer:coarse)').matches); }
  function lowPower(){
    var cores = navigator.hardwareConcurrency || 8, mem = navigator.deviceMemory || 8;
    var save = navigator.connection && navigator.connection.saveData;
    return !!save || (isMobile() && (cores <= 4 || mem <= 2));
  }
  function webglOK(){
    try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); }
    catch(e){ return false; }
  }
  function loadScript(src){
    return new Promise(function(res, rej){
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = function(){ res(true); }; s.onerror = function(){ rej(new Error('failed ' + src)); };
      document.head.appendChild(s);
    });
  }

  /* ---- live weather -> scene state ---- */
  function readWeather(){
    var c = (typeof data !== 'undefined' && data && data.current) || {};
    state.windSpeed = +c.wind_speed_10m || 0;
    state.windDir = (+c.wind_direction_10m || 0) * Math.PI / 180;
    state.pressure = +c.pressure_msl || 1013;
    state.temp = +c.temperature_2m || 15;
    state.swell = Math.max(0, Math.min(1, state.windSpeed / 40));
    var tk = (typeof tab !== 'undefined') ? tab : '';
    var moodByTab = { today:0.35, week:0.2, maps:0.85, uv:1.0, air:0.5, sky:0.9 };
    state.targetMood = (moodByTab[tk] != null) ? moodByTab[tk] : 0.4;
  }

  /* ---- build scene ---- */
  function build(){
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, 0.4, 6.2);

    ambLight = new THREE.AmbientLight(0x99aaff, 0.55); scene.add(ambLight);
    dirLight = new THREE.DirectionalLight(0xffd27f, 1.0); dirLight.position.set(3, 4, 5); scene.add(dirLight);

    globe = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.7, 4),
      new THREE.MeshBasicMaterial({ color:0x9fd0ff, wireframe:true, transparent:true, opacity:0.30 })
    );
    scene.add(globe);

    atmo = new THREE.Mesh(
      new THREE.SphereGeometry(1.98, 32, 32),
      new THREE.MeshBasicMaterial({ color:0x66aaff, transparent:true, opacity:0.08, side:THREE.BackSide })
    );
    scene.add(atmo);

    var N = 1600, pos = new Float32Array(N * 3);
    for (var i=0;i<N;i++){
      var r = 2.2 + Math.random()*1.3, th = Math.random()*Math.PI*2, ph = Math.acos(2*Math.random()-1);
      pos[i*3]   = r * Math.sin(ph) * Math.cos(th);
      pos[i*3+1] = r * Math.cos(ph);
      pos[i*3+2] = r * Math.sin(ph) * Math.sin(th);
    }
    var pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    particles = new THREE.Points(pg, new THREE.PointsMaterial({ color:0xffffff, size:0.035, transparent:true, opacity:0.7 }));
    scene.add(particles);

    windGroup = new THREE.Group();
    for (var w=0; w<6; w++){
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.35 + w*0.12, 0.008, 6, 90),
        new THREE.MeshBasicMaterial({ color:0xbfe0ff, transparent:true, opacity:0.22 })
      );
      ring.rotation.x = Math.PI/2 + (w-3)*0.06; ring.rotation.y = w*0.5;
      windGroup.add(ring);
    }
    scene.add(windGroup);

    isobars = new THREE.Group();
    for (var b=0; b<4; b++){
      var tor = new THREE.Mesh(
        new THREE.TorusGeometry(2.55 + b*0.28, 0.006, 6, 100),
        new THREE.MeshBasicMaterial({ color:0x88aaff, transparent:true, opacity:0.0 })
      );
      tor.rotation.x = Math.PI/2; isobars.add(tor);
    }
    scene.add(isobars);

    wave = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9, 32, 32),
      new THREE.MeshBasicMaterial({ color:0x7fb0ff, wireframe:true, transparent:true, opacity:0.16 })
    );
    wave.rotation.x = -Math.PI/2; wave.position.y = -2.5;
    waveBase = Float32Array.from(wave.geometry.attributes.position.array);
    scene.add(wave);

    clock = new THREE.Clock();
  }

  /* ---- per-frame ---- */
  function applyWeather(dt){
    state.t += dt;
    state.mood += (state.targetMood - state.mood) * Math.min(1, dt * 2.5);
    var p = state.progress;

    var ang = p * Math.PI * 2 + state.t * 0.05;
    var rad = 6.2 - p * 0.8;
    camera.position.x = Math.sin(ang) * rad;
    camera.position.z = Math.cos(ang) * rad;
    camera.position.y = 0.5 - p * 1.0;
    camera.lookAt(0, 0, 0);

    globe.rotation.y += dt * 0.10;
    atmo.rotation.y -= dt * 0.04;
    particles.rotation.y += dt * 0.02;
    particles.rotation.x = Math.sin(state.t * 0.1) * 0.05;
    var spread = 1 + (1013 - state.pressure) / 60 + state.swell * 0.15;
    particles.scale.setScalar(Math.max(0.85, Math.min(1.4, spread)));

    windGroup.rotation.y = state.windDir + state.t * (0.1 + state.windSpeed * 0.02);
    windGroup.rotation.z = Math.sin(state.t * 0.2) * 0.1;
    windGroup.children.forEach(function(r, i){ r.material.opacity = 0.12 + state.swell * 0.25; });

    var cool = p > 0.5 ? 0.0 : 0.0; /* isobars belong to the cool (maps/science) mood */
    var isoA = Math.max(0, (0.55 - state.mood)) * 0.9;
    isobars.children.forEach(function(t, i){ t.material.opacity = isoA * (0.6 + i*0.1); t.rotation.z += dt * (0.05 + i*0.02); });

    var pos = wave.geometry.attributes.position.array;
    var amp = 0.12 + Math.max(0, (1013 - state.pressure) / 35) + state.swell * 0.35;
    for (var i=0;i<pos.length;i+=3){
      var x = waveBase[i], y = waveBase[i+1];
      pos[i+2] = Math.sin(x * 0.9 + state.t * 1.2) * amp + Math.cos(y * 0.7 + state.t * 0.9) * amp * 0.6;
    }
    wave.geometry.attributes.position.needsUpdate = true;

    var warm = state.mood;
    dirLight.color.setRGB(0.55 + warm*0.45, 0.65 + warm*0.15, 1.0 - warm*0.5);
    dirLight.intensity = 0.8 + warm * 0.6;
    ambLight.color.setRGB(0.55 + warm*0.3, 0.62 + warm*0.1, 1.0 - warm*0.25);
  }

  function loop(){
    if (!running) return;
    var dt = Math.min(0.05, clock.getDelta());
    applyWeather(dt);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  }

  function start(){ if (running) return; running = true; clock.start(); raf = requestAnimationFrame(loop); }
  function stop(){ running = false; if (raf) cancelAnimationFrame(raf); raf = null; }

  function onResize(){
    if (!renderer) return;
    camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function init(){
    canvas = document.getElementById('sky3d');
    if (!canvas){ canvas = document.createElement('canvas'); canvas.id = 'sky3d'; document.body.appendChild(canvas); }
    renderer = new THREE.WebGLRenderer({ canvas:canvas, alpha:true, antialias:!isMobile() });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x000000, 0);

    build();
    readWeather();
    setInterval(readWeather, 2000);

    if (window.gsap && window.ScrollTrigger){
      gsap.registerPlugin(ScrollTrigger);
      gsap.to(state, { progress:1, ease:'none', scrollTrigger:{ trigger:document.documentElement, start:'top top', end:'bottom bottom', scrub:1 } });
    }
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', function(){ document.hidden ? stop() : start(); });
    canvas.addEventListener('webglcontextlost', function(e){ e.preventDefault(); stop(); document.documentElement.classList.add('sky3d-off'); });

    document.documentElement.classList.add('sky3d-on');
    start();
  }

  function boot(){
    if (started) return; started = true;
    if (lowPower() || !webglOK()){ document.documentElement.classList.add('sky3d-off'); return; }
    var base = 'https://unpkg.com/';
    Promise.all([
      loadScript(base + 'three@0.128.0/build/three.min.js'),
      loadScript(base + 'gsap@3.12.5/dist/gsap.min.js'),
      loadScript(base + 'gsap@3.12.5/dist/ScrollTrigger.min.js')
    ]).then(function(){
      if (!window.THREE || !window.gsap || !window.ScrollTrigger) throw new Error('libs missing');
      init();
    }).catch(function(){ document.documentElement.classList.add('sky3d-off'); });
  }

  window.Sky3D = { init:boot, refresh:readWeather, stop:stop, start:start, get ready(){ return !!renderer; }, __ready:true };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();