const menuToggle = document.querySelector(".menu-toggle");
const navigation = document.querySelector(".site-nav");
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const scrollProgress = document.createElement("div");
scrollProgress.className = "scroll-progress";
scrollProgress.setAttribute("aria-hidden", "true");
document.body.prepend(scrollProgress);

let scrollUpdatePending = false;
function updateScrollProgress() {
  if (scrollUpdatePending) return;
  scrollUpdatePending = true;
  window.requestAnimationFrame(() => {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollableHeight > 0 ? window.scrollY / scrollableHeight : 0;
    scrollProgress.style.transform = `scaleX(${progress})`;
    scrollUpdatePending = false;
  });
}

window.addEventListener("scroll", updateScrollProgress, { passive: true });
window.addEventListener("resize", updateScrollProgress);
updateScrollProgress();

menuToggle.addEventListener("click", () => {
  const expanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!expanded));
  menuToggle.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
  navigation.classList.toggle("open", !expanded);
});

navigation.addEventListener("click", (event) => {
  if (event.target.closest("a")) {
    navigation.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open navigation");
  }
});

document.querySelector("#year").textContent = new Date().getFullYear();

const revealTargets = document.querySelectorAll(".section-wrap, .about-band, .contact-inner, .map-placeholder");
if (!prefersReducedMotion && "IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });

  revealTargets.forEach((target) => {
    target.classList.add("reveal-on-scroll");
    revealObserver.observe(target);
  });
} else {
  revealTargets.forEach((target) => target.classList.add("is-visible"));
}

const navLinks = [...navigation.querySelectorAll('a[href^="#"]')];
const navSections = navLinks
  .map((link) => document.querySelector(link.getAttribute("href")))
  .filter(Boolean);

if ("IntersectionObserver" in window) {
  const sectionObserver = new IntersectionObserver((entries) => {
    const visibleSection = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!visibleSection) return;

    navLinks.forEach((link) => {
      if (link.getAttribute("href") === `#${visibleSection.target.id}`) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }, { rootMargin: "-20% 0px -65% 0px", threshold: 0 });

  navSections.forEach((section) => sectionObserver.observe(section));
}

const heroSection = document.querySelector(".hero");
const heroImage = heroSection.querySelector(".hero-image");
const heroCount = heroSection.querySelector(".hero-count");
const heroDots = [...heroSection.querySelectorAll("[data-hero-slide]")];
// HERO PHOTO ORDER: Replace or reorder these original-quality image paths to update the homepage carousel.
const heroSlides = [
  {
    src: "assets/hero-cover-1.jpeg",
    alt: "Bride and groom beneath a floral wedding canopy as colorful smoke rises"
  },
  {
    src: "assets/hero-cover-2.jpeg",
    alt: "Bride standing beside a reflective pool at dusk"
  },
  {
    src: "assets/hero-cover-3.jpeg",
    alt: "Groom standing in a rocky river landscape"
  },
  {
    src: "assets/hero-cover-4.jpeg",
    alt: "Bride and groom holding hands in a rocky river"
  }
];
let activeHeroSlide = 0;

function showHeroSlide(index) {
  activeHeroSlide = (index + heroSlides.length) % heroSlides.length;
  const slide = heroSlides[activeHeroSlide];
  heroImage.classList.add("is-changing");
  window.setTimeout(() => {
    heroImage.src = slide.src;
    heroImage.alt = slide.alt;
    heroImage.classList.remove("is-changing");
  }, 140);
  heroCount.textContent = `${String(activeHeroSlide + 1).padStart(2, "0")} / ${String(heroSlides.length).padStart(2, "0")}`;
  heroDots.forEach((dot, dotIndex) => {
    dot.setAttribute("aria-pressed", String(dotIndex === activeHeroSlide));
  });
}

heroSection.querySelector("[data-hero-prev]").addEventListener("click", () => showHeroSlide(activeHeroSlide - 1));
heroSection.querySelector("[data-hero-next]").addEventListener("click", () => showHeroSlide(activeHeroSlide + 1));
heroDots.forEach((dot) => {
  dot.addEventListener("click", () => showHeroSlide(Number(dot.dataset.heroSlide)));
});

if (!prefersReducedMotion) {
  window.setInterval(() => {
    if (!document.hidden && !heroSection.matches(":hover") && !heroSection.contains(document.activeElement)) {
      showHeroSlide(activeHeroSlide + 1);
    }
  }, 6500);
}

const filterButtons = [...document.querySelectorAll(".filter-button")];
const projects = [...document.querySelectorAll(".project-card")];

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    filterButtons.forEach((item) => {
      const active = item === button;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    projects.forEach((project) => {
      project.hidden = button.dataset.filter !== "all" && project.dataset.category !== button.dataset.filter;
    });
  });
});

const lightbox = document.querySelector(".lightbox");
const lightboxImage = lightbox.querySelector("img");
const lightboxCaption = lightbox.querySelector("figcaption");
let currentProject = 0;
let lastFocusedElement;

function showProject(index) {
  currentProject = (index + projects.length) % projects.length;
  const project = projects[currentProject];
  const image = project.querySelector("img");
  lightboxImage.src = project.dataset.image;
  lightboxImage.alt = image.alt;
  lightboxCaption.textContent = project.dataset.title;
}

projects.forEach((project, index) => {
  project.addEventListener("click", () => {
    lastFocusedElement = document.activeElement;
    showProject(index);
    lightbox.showModal();
    document.body.classList.add("no-scroll");
    lightbox.querySelector(".lightbox-close").focus();
  });
});

function closeLightbox() {
  lightbox.close();
  document.body.classList.remove("no-scroll");
  if (lastFocusedElement) lastFocusedElement.focus();
}

lightbox.querySelector(".lightbox-close").addEventListener("click", closeLightbox);
lightbox.querySelector(".lightbox-prev").addEventListener("click", () => showProject(currentProject - 1));
lightbox.querySelector(".lightbox-next").addEventListener("click", () => showProject(currentProject + 1));
lightbox.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeLightbox();
});
document.addEventListener("keydown", (event) => {
  if (!lightbox.open) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeLightbox();
  } else if (event.key === "ArrowLeft") {
    showProject(currentProject - 1);
  } else if (event.key === "ArrowRight") {
    showProject(currentProject + 1);
  }
});
let swipeStartX = null;
const lightboxFigure = lightbox.querySelector("figure");
lightboxFigure.addEventListener("pointerdown", (event) => {
  swipeStartX = event.pointerType === "touch" ? event.clientX : null;
});
lightboxFigure.addEventListener("pointerup", (event) => {
  if (swipeStartX === null) return;
  const swipeDistance = event.clientX - swipeStartX;
  swipeStartX = null;
  if (Math.abs(swipeDistance) > 48) showProject(currentProject + (swipeDistance < 0 ? 1 : -1));
});
lightboxFigure.addEventListener("pointercancel", () => {
  swipeStartX = null;
});
lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox) closeLightbox();
});
lightbox.addEventListener("close", () => document.body.classList.remove("no-scroll"));

document.querySelectorAll(".service-card").forEach((card) => {
  card.addEventListener("click", () => {
    const service = document.querySelector("#enquiry-form select[name=eventType]");
    const mapping = {
      "Wedding Photography & Cinematography": "Wedding",
      "Engagement Shoots": "Engagement",
      "Pre-wedding Films / Photos": "Pre-wedding",
      "Birthday & Private Events": "Birthday",
      "Custom Packages": "Other"
    };
    if (mapping[card.dataset.service]) service.value = mapping[card.dataset.service];
  });
});

const eventDate = document.querySelector('input[name="eventDate"]');
const today = new Date();
today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
eventDate.min = today.toISOString().slice(0, 10);

const enquiryForm = document.querySelector("#enquiry-form");
const formMessage = enquiryForm.querySelector(".form-message");
const submitButton = enquiryForm.querySelector(".form-submit");
enquiryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  formMessage.textContent = "";
  if (!enquiryForm.reportValidity()) return;

  const formData = new FormData(enquiryForm);
  const data = Object.fromEntries(formData.entries());
  data.consent = formData.has("consent");
  submitButton.disabled = true;
  submitButton.textContent = "Sending…";
  formMessage.textContent = "Sending your enquiry…";
  formMessage.classList.remove("is-error");

  try {
    const response = await fetch("/api/enquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "We couldn’t send your enquiry. Please try again.");
    }

    enquiryForm.reset();
    formMessage.textContent = result.message;
  } catch (error) {
    console.error("Could not submit website enquiry.", error);
    formMessage.textContent = error instanceof TypeError
      ? "We couldn’t reach the server. Please check your connection and try again."
      : error.message;
    formMessage.classList.add("is-error");
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = 'Send your enquiry <span aria-hidden="true">↗</span>';
  }
});
