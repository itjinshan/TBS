import React, { useState, useEffect } from 'react';
import PropTypes from "prop-types";
import { connect } from "react-redux";
import { useTranslation } from "react-i18next";
import TripIntakePanel from '../tripPlanner/TripIntakePanel';
import './Home.css';

// Homepage copy describes only what the planner really does today; see the
// home.why / home.howItWorks keys in the translation catalogs.
const WHY_FEATURES = [
  { key: 'chat', icon: 'fa-comments' },
  { key: 'byArea', icon: 'fa-map-location-dot' },
  { key: 'adjust', icon: 'fa-up-down-left-right' },
  { key: 'maps', icon: 'fa-map' }
];
const HOW_IT_WORKS_STEPS = ['tell', 'plan', 'adjust'];
// Reuses the three colored card styles from Home.css.
const STEP_CARD_STYLES = ['blog', 'tips', 'deals'];

// Hero background images; one is picked at random on each visit.
const HERO_BACKGROUNDS = [
  'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1920',
  'https://images.unsplash.com/photo-1483728642387-6c3bdd6c93e5?auto=format&fit=crop&w=1920',
  'https://images.unsplash.com/photo-1464037866556-6812c9d1c72e?auto=format&fit=crop&w=1920',
  'https://images.unsplash.com/photo-1470115636492-6d2b56f9146d?auto=format&fit=crop&w=1920',
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1920'
];

const Home = () => {
  const { t } = useTranslation();

  const destinations = [
    {
      id: 1,
      key: 'bali',
      image: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=800'
    },
    {
      id: 2,
      key: 'paris',
      image: 'https://images.unsplash.com/photo-1431274172761-fca41d930114?auto=format&fit=crop&w=800'
    },
    {
      id: 3,
      key: 'tokyo',
      image: 'https://images.unsplash.com/photo-1492571350019-22de08371fd3?auto=format&fit=crop&w=800'
    },
    {
      id: 4,
      key: 'newYork',
      image: 'https://images.unsplash.com/photo-1485871981521-5b1fd3805eee?auto=format&fit=crop&w=800'
    },
    {
      id: 5,
      key: 'santorini',
      image: 'https://images.unsplash.com/photo-1519602035691-16ac091344ef?auto=format&fit=crop&w=800'
    },
    {
      id: 6,
      key: 'sydney',
      image: 'https://images.unsplash.com/photo-1523428096881-5bd79d043006?auto=format&fit=crop&w=800'
    }
  ];


  // State for random background
  const [heroBackground, setHeroBackground] = useState('');

  // Set random background on component mount
  useEffect(() => {
    const randomImage = HERO_BACKGROUNDS[Math.floor(Math.random() * HERO_BACKGROUNDS.length)];
    setHeroBackground(randomImage);
  }, []);

  return (
    <div className="travel-home">
      {/* Hero Section with Search */}
      <section 
          className="hero-section"
          style={{ 
          backgroundImage: heroBackground 
            ? `linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), url(${heroBackground})`
            : 'linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5))'
        }}
      >
        <div className="hero-content">
          <h1>{t('hero.title')}</h1>
          <p>{t('hero.subtitle')}</p>

          <TripIntakePanel />

          <div className="hero-tags">
            <span>{t('hero.popular')}</span>
            <span className="hero-tag">{t('hero.tags.beach')}</span>
            <span className="hero-tag">{t('hero.tags.mountain')}</span>
            <span className="hero-tag">{t('hero.tags.city')}</span>
            <span className="hero-tag">{t('hero.tags.adventure')}</span>
          </div>
        </div>
      </section>

      {/* Featured Destinations */}
      <section className="featured-destinations">
        <h2>{t('home.featured.title')}</h2>
        <p>{t('home.featured.subtitle')}</p>
        
        <div className="horizontal-scroll">
          {destinations.map((destination) => (
            <div key={destination.id} className="destination-card">
              <div className="card-image" style={{ backgroundImage: `url(${destination.image})` }}>
                <div className="card-overlay">
                  <h3>{t(`home.destinations.${destination.key}.title`)}</h3>
                  <p>{t(`home.destinations.${destination.key}.subtitle`)}</p>
                  <button className="explore-btn">{t('home.featured.explore')}</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Why plan with Eazigo: what the planner actually does */}
      <section className="why-choose-us">
        <h2>{t('home.why.title')}</h2>
        <div className="features-grid">
          {WHY_FEATURES.map(({ key, icon }) => (
            <div key={key} className="feature">
              <i className={`fas ${icon}`}></i>
              <h3>{t(`home.why.${key}.title`)}</h3>
              <p>{t(`home.why.${key}.body`)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="travel-inspiration">
        <h2>{t('home.howItWorks.title')}</h2>
        <p>{t('home.howItWorks.subtitle')}</p>
        <div className="inspiration-grid">
          {HOW_IT_WORKS_STEPS.map((key, index) => (
            <div key={key} className={`inspiration-card ${STEP_CARD_STYLES[index]}`}>
              <span className="step-label">{t('home.howItWorks.step', { number: index + 1 })}</span>
              <h3>{t(`home.howItWorks.${key}.title`)}</h3>
              <p>{t(`home.howItWorks.${key}.body`)}</p>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
};

// map props to PropTypes for type checking
Home.propTypes = {
    auth: PropTypes.object.isRequired
};

const mapStateToProps = state => ({
    auth: state.auth
});

export default connect(
    mapStateToProps
)(Home);