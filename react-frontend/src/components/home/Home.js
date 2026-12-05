import React, { useState, useEffect } from 'react';
import PropTypes from "prop-types";
import { connect } from "react-redux";
import { useTranslation } from "react-i18next";
import TripIntakePanel from '../tripPlanner/TripIntakePanel';
import './Home.css';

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

  // Hero background images array
  const heroBackgrounds = [
    'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1920',
    'https://images.unsplash.com/photo-1483728642387-6c3bdd6c93e5?auto=format&fit=crop&w=1920',
    'https://images.unsplash.com/photo-1464037866556-6812c9d1c72e?auto=format&fit=crop&w=1920',
    'https://images.unsplash.com/photo-1470115636492-6d2b56f9146d?auto=format&fit=crop&w=1920',
    'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1920'
  ];

  // State for random background
  const [heroBackground, setHeroBackground] = useState('');

  // Set random background on component mount
  useEffect(() => {
    const randomImage = heroBackgrounds[Math.floor(Math.random() * heroBackgrounds.length)];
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
            <a href="#">{t('hero.tags.beach')}</a>
            <a href="#">{t('hero.tags.mountain')}</a>
            <a href="#">{t('hero.tags.city')}</a>
            <a href="#">{t('hero.tags.adventure')}</a>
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

      {/* Why Choose Us */}
      <section className="why-choose-us">
        <h2>{t('home.why.title')}</h2>
        <div className="features-grid">
          <div className="feature">
            <i className="fas fa-globe"></i>
            <h3>{t('home.why.coverage.title')}</h3>
            <p>{t('home.why.coverage.body')}</p>
          </div>
          <div className="feature">
            <i className="fas fa-dollar-sign"></i>
            <h3>{t('home.why.prices.title')}</h3>
            <p>{t('home.why.prices.body')}</p>
          </div>
          <div className="feature">
            <i className="fas fa-headset"></i>
            <h3>{t('home.why.support.title')}</h3>
            <p>{t('home.why.support.body')}</p>
          </div>
          <div className="feature">
            <i className="fas fa-shield-alt"></i>
            <h3>{t('home.why.safety.title')}</h3>
            <p>{t('home.why.safety.body')}</p>
          </div>
        </div>
      </section>

      {/* Travel Inspiration */}
      <section className="travel-inspiration">
        <h2>{t('home.inspiration.title')}</h2>
        <p>{t('home.inspiration.subtitle')}</p>
        <div className="inspiration-grid">
          <div className="inspiration-card blog">
            <h3>{t('home.inspiration.blogs.title')}</h3>
            <p>{t('home.inspiration.blogs.body')}</p>
            <button>{t('home.inspiration.blogs.cta')}</button>
          </div>
          <div className="inspiration-card tips">
            <h3>{t('home.inspiration.tips.title')}</h3>
            <p>{t('home.inspiration.tips.body')}</p>
            <button>{t('home.inspiration.tips.cta')}</button>
          </div>
          <div className="inspiration-card deals">
            <h3>{t('home.inspiration.deals.title')}</h3>
            <p>{t('home.inspiration.deals.body')}</p>
            <button>{t('home.inspiration.deals.cta')}</button>
          </div>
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