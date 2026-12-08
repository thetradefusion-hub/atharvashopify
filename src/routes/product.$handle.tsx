import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2,
  Package,
  Star,
  Minus,
  Plus,
  Truck,
  Shield,
  Leaf,
  CreditCard,
  Clock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  User,
  Heart,
  Share2,
  Award,
  RotateCcw,
  Zap,
  ThumbsUp,
  X,
  ChevronLeft,
  ChevronRight,
  BadgeCheck,
  ZoomIn,
  ShoppingCart,
} from "lucide-react";
import {
  storefrontApiRequest,
  STOREFRONT_PRODUCT_BY_HANDLE_QUERY,
  findProductImageIndexForVariant,
  STOREFRONT_PRODUCTS_QUERY,
} from "@/lib/shopify";
import {
  enrichReviewStateWithList,
  parseProductReviewState,
} from "@/lib/shopify-product-reviews";
import { fetchJudgeMeReviewsForProduct } from "@/lib/judgeme-reviews-fetch";
import { trackMetaViewContent } from "@/lib/meta-pixel";
import { useCartStore } from "@/stores/cartStore";
import {
  buildShiprocketProductPayload,
  isShiprocketCheckoutConfigured,
  shiprocketBuyDirect,
  shopifyVariantGidToNumericId,
} from "@/lib/shiprocket-checkout";
import { isRazorpayMagicCheckoutConfigured } from "@/lib/razorpay-magic-checkout";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { WhatsAppFloat } from "@/components/WhatsAppFloat";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { ScrollReveal } from "@/components/ScrollReveal";
import { Button } from "@/components/ui/button";
import {
  getJudgeMeConfig,
  JudgeMePreviewBadge,
  useJudgeMeLoader,
} from "@/components/JudgeMe";
import { JudgeMeWriteReviewDialog } from "@/components/JudgeMeWriteReviewDialog";
import { BuyNowShiprocketBar } from "@/components/BuyNowShiprocketBar";
import { ProductStructuredData } from "@/components/ProductStructuredData";
import { FDA_STRUCTURED_CLAIM_DISCLAIMER } from "@/lib/compliance";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { cn } from "@/lib/utils";

function coerceSearchString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(Math.trunc(value));
  }
  return undefined;
}

export const Route = createFileRoute("/product/$handle")({
  component: ProductPage,
  validateSearch: (search: Record<string, unknown>) => ({
    // Shopify ads/emails send ?variant=123 or ?variant_id=123 (sometimes as a number).
    variant: coerceSearchString(search.variant ?? search.variant_id),
    pb: coerceSearchString(search.pb),
  }),
  head: ({ params }) => {
    const readable = params.handle
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return {
      meta: [
        { title: `${readable} — Atharva Health Solutions herbal wellness | atharvahealthsolutions.com` },
        {
          name: "description",
          content: `Shop ${readable} at Atharva Health Solutions — Ayurvedic-inspired herbal wellness, secure checkout, and India-wide delivery. Not intended to diagnose, treat, cure, or prevent disease.`,
        },
      ],
    };
  },
});

// Visual highlights row shown right under the description — quick-glance USPs.
const TRUST_HIGHLIGHTS = [
  { icon: Truck, label: "Free Shipping", sub: "Prepaid ₹249+" },
  { icon: CreditCard, label: "Cash on Delivery", sub: "Where available" },
  { icon: RotateCcw, label: "7-Day Returns", sub: "See policy" },
  { icon: Shield, label: "Secure checkout", sub: "Encrypted pay" },
  { icon: Award, label: "AYUSH range", sub: "Quality-first" },
  { icon: Leaf, label: "Herbal-first", sub: "Label transparency" },
] as const;

function ProductPage() {
  const { handle } = Route.useParams();
  const { variant: variantFromUrl } = Route.useSearch();
  const navigate = useNavigate({ from: "/product/$handle" });
  const [product, setProduct] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedImage, setSelectedImage] = useState(0);
  const [mobileGalleryApi, setMobileGalleryApi] = useState<CarouselApi | null>(null);
  const [selectedVariant, setSelectedVariant] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [recommendedProducts, setRecommendedProducts] = useState<any[]>([]);

  // New UX state — wishlist toggle, lightbox, review filter,
  // social-proof rotation, FBT bundle selection, and a sticky-CTA visibility flag.
  const [wishlisted, setWishlisted] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<number | "all">("all");
  const [reviewSort, setReviewSort] = useState<"recent" | "helpful">("recent");
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [fbtSelection, setFbtSelection] = useState<Record<string, boolean>>({});
  const [showStickyCta, setShowStickyCta] = useState(false);
  const ctaRef = useRef<HTMLDivElement | null>(null);

  const addItem = useCartStore((s) => s.addItem);
  const isLoading = useCartStore((s) => s.isLoading);

  // Show a slim desktop sticky CTA when the user scrolls past the in-page ATC.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const el = ctaRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        // When the in-page CTA scrolls fully out of view, surface the docked one.
        setShowStickyCta(!entry.isIntersecting);
      },
      { threshold: 0, rootMargin: "-100px 0px 0px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [product]);

  useEffect(() => {
    setSelectedImage(0);
  }, [handle]);

  useEffect(() => {
    if (!mobileGalleryApi) return;
    const onSelect = () => {
      setSelectedImage(mobileGalleryApi.selectedScrollSnap());
    };
    mobileGalleryApi.on("select", onSelect);
    mobileGalleryApi.on("reInit", onSelect);
    return () => {
      mobileGalleryApi.off("select", onSelect);
      mobileGalleryApi.off("reInit", onSelect);
    };
  }, [mobileGalleryApi]);

  useEffect(() => {
    if (!mobileGalleryApi) return;
    if (mobileGalleryApi.selectedScrollSnap() !== selectedImage) {
      mobileGalleryApi.scrollTo(selectedImage);
    }
  }, [selectedImage, mobileGalleryApi]);

  useEffect(() => {
    async function load() {
      try {
        const data = await storefrontApiRequest(STOREFRONT_PRODUCT_BY_HANDLE_QUERY, { handle });
        setProduct(data?.data?.productByHandle);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [handle]);

  useEffect(() => {
    async function loadRecommended() {
      try {
        const data = await storefrontApiRequest(STOREFRONT_PRODUCTS_QUERY, { first: 6 });
        const products = data?.data?.products?.edges || [];
        setRecommendedProducts(products.filter((p: any) => p.node.handle !== handle).slice(0, 4));
      } catch (e) {
        console.error(e);
      }
    }
    loadRecommended();
  }, [handle]);

  useEffect(() => {
    if (!product?.variants?.edges?.length) return;
    const numeric = String(variantFromUrl ?? "").replace(/\D/g, "");
    if (numeric) {
      const idx = product.variants.edges.findIndex(
        (e: { node: { id: string } }) => shopifyVariantGidToNumericId(e.node.id) === numeric,
      );
      if (idx >= 0) {
        setSelectedVariant(idx);
        setQuantity(1);
      }
      return;
    }
    if (product.variants.edges.length < 2) return;
    const firstId = product.variants.edges[0]?.node?.id;
    if (!firstId) return;
    void navigate({
      search: (prev) => ({ ...prev, variant: shopifyVariantGidToNumericId(firstId) }),
      replace: true,
    });
  }, [product, variantFromUrl, navigate]);

  // When the selected variant changes, show that variant's image from Shopify.
  useEffect(() => {
    if (!product?.images?.edges?.length) return;
    const variantNode = product.variants?.edges?.[selectedVariant]?.node;
    const variantImageUrl = variantNode?.image?.url;
    if (!variantImageUrl) return;
    const idx = findProductImageIndexForVariant(product.images.edges, variantImageUrl);
    setSelectedImage(idx);
  }, [selectedVariant, product]);

  useEffect(() => {
    if (!product) return;
    const variantNode = product.variants?.edges?.[selectedVariant]?.node;
    if (!variantNode) return;
    trackMetaViewContent({
      id: variantNode.id,
      title: product.title,
      price: parseFloat(variantNode.price?.amount ?? "0"),
      currency: variantNode.price?.currencyCode,
    });
  }, [product?.id, selectedVariant]);

  const handleAddToCart = async () => {
    if (!product) return;
    const variant = product.variants.edges[selectedVariant]?.node;
    if (!variant) return;
    await addItem({
      product: { node: product },
      variantId: variant.id,
      variantTitle: variant.title,
      price: variant.price,
      quantity,
      selectedOptions: variant.selectedOptions || [],
    });
    toast.success("Added to cart!", { description: product.title });
  };

  const handleRecommendedAddToCart = async (p: any, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const variantNode = p.variants?.edges?.[0]?.node;
    if (!variantNode?.availableForSale) {
      toast.error("Out of stock");
      return;
    }
    await addItem({
      product: { node: p },
      variantId: variantNode.id,
      variantTitle: variantNode.title,
      price: variantNode.price,
      quantity: 1,
      selectedOptions: variantNode.selectedOptions || [],
    });
    toast.success("Added to cart!", { description: p.title });
  };

  const handleBuyNow = async () => {
    if (!product) return;
    const v = product.variants.edges[selectedVariant]?.node;
    if (!v || v.availableForSale === false) return;
    if (isRazorpayMagicCheckoutConfigured()) {
      await handleAddToCart();
      const { cartId, items } = useCartStore.getState();
      if (!cartId || items.length === 0) {
        toast.error("Could not prepare cart for Magic Checkout.");
        return;
      }
      window.location.assign("/checkout");
      return;
    }
    if (isShiprocketCheckoutConfigured()) {
      try {
        await shiprocketBuyDirect(buildShiprocketProductPayload(v.id, quantity));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Checkout failed");
        await handleAddToCart();
      }
      return;
    }
    // Native Shopify Checkout (Storefront Cart API) — used when Magic/Fastrr are off.
    await handleAddToCart();
    const url = useCartStore.getState().getCheckoutUrl();
    if (url) {
      window.location.assign(url);
      return;
    }
    toast.message("Added to cart", {
      description: "Open cart to complete checkout.",
    });
  };

  // Add the FBT bundle (this product + every selected recommended product)
  // to the cart in one click. Each bundled product uses its first variant.
  const handleAddBundle = async () => {
    if (!product) return;
    const variant = product.variants.edges[selectedVariant]?.node;
    if (variant) {
      await addItem({
        product: { node: product },
        variantId: variant.id,
        variantTitle: variant.title,
        price: variant.price,
        quantity: 1,
        selectedOptions: variant.selectedOptions || [],
      });
    }
    const picked = recommendedProducts.filter((edge: any) => fbtSelection[edge.node.id]);
    for (const edge of picked) {
      const p = edge.node;
      const v = p.variants?.edges?.[0]?.node;
      if (!v) continue;
      await addItem({
        product: { node: p },
        variantId: v.id,
        variantTitle: v.title,
        price: v.price,
        quantity: 1,
        selectedOptions: v.selectedOptions || [],
      });
    }
    toast.success(`${picked.length + 1} items added to cart!`, {
      description: "Bundle applied — happy savings 🎉",
    });
  };

  const handleShare = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const shareData = {
      title: product?.title,
      text: `Check out ${product?.title} on Atharva Health Solutions`,
      url,
    };
    if (typeof navigator !== "undefined" && (navigator as any).share) {
      try {
        await (navigator as any).share(shareData);
        return;
      } catch {
        // user cancelled — fall through to clipboard.
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied!", { description: "Share it with anyone." });
    }
  };

  // -------------------------------------------------------------------------
  // Derived values & memos — IMPORTANT: these must be declared *before* any
  // early `return` below, otherwise React will see a different number of
  // hooks across renders ("Rendered more hooks than during the previous
  // render"). Each value is null-safe so that it works during the first
  // render when `product` is still null.
  // -------------------------------------------------------------------------
  const images: any[] = product?.images?.edges ?? [];
  const variant = product?.variants?.edges?.[selectedVariant]?.node;
  const comparePrice = variant?.compareAtPrice ? parseFloat(variant.compareAtPrice.amount) : null;
  const price = variant ? parseFloat(variant.price.amount) : 0;
  /** Always shown next to PDP prices (promo badge). */
  const PROMO_OFF_PERCENT = 10;
  const savings = comparePrice && comparePrice > price ? comparePrice - price : 0;
  const inStock = variant ? variant.availableForSale !== false : true;

  // Pseudo-stock indicator: faux "X left" when low. Memoised so the same
  // product always shows the same number on re-renders (no flicker).
  const lowStockCount = useMemo(() => {
    if (!product || !inStock) return 0;
    const seed = (product.id || "x").length;
    return 3 + (seed % 7);
  }, [product, inStock]);
  const isLowStock = lowStockCount > 0 && lowStockCount <= 7;

  // FBT companions = first 2 recommended products. Memoised so the array
  // identity is stable for the bundle-total useMemo below.
  const fbtCompanions = useMemo(() => recommendedProducts.slice(0, 2), [recommendedProducts]);
  const fbtBundleTotal = useMemo(() => {
    let sum = price;
    fbtCompanions.forEach((edge: any) => {
      if (fbtSelection[edge.node.id]) {
        const p = parseFloat(edge.node.variants?.edges?.[0]?.node?.price?.amount ?? "0");
        sum += p;
      }
    });
    return sum;
  }, [price, fbtCompanions, fbtSelection]);

  const reviewStateFromMf = useMemo(() => parseProductReviewState(product), [product]);
  const [liveJudgeMeReviews, setLiveJudgeMeReviews] = useState<
    ReturnType<typeof parseProductReviewState>["reviews"]
  >([]);

  const judgemeCfg = useMemo(() => getJudgeMeConfig(), []);
  const [writeReviewOpen, setWriteReviewOpen] = useState(false);

  const handleWriteReview = () => {
    if (!product) return;
    if (judgemeCfg) {
      setWriteReviewOpen(true);
      return;
    }
    toast.info("Review form is not configured for this store.");
  };

  const refetchLiveReviews = useCallback(() => {
    if (!product?.id) return;
    setReviewsLoading(true);
    void fetchJudgeMeReviewsForProduct(product.id, { loadAll: true }).then((data) => {
      setLiveJudgeMeReviews(data.reviews);
      setReviewsLoading(false);
    });
  }, [product?.id]);

  useEffect(() => {
    let cancelled = false;
    setLiveJudgeMeReviews([]);
    setReviewPage(1);
    setReviewsLoading(false);

    if (!product?.id) return;
    if (reviewStateFromMf.reviews.length > 0) return;

    setReviewsLoading(true);
    void fetchJudgeMeReviewsForProduct(product.id, { loadAll: true })
      .then((data) => {
        if (!cancelled) {
          setLiveJudgeMeReviews(data.reviews);
          setReviewsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setReviewsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [product?.id, reviewStateFromMf.reviews.length]);

  const reviewState = useMemo(
    () => enrichReviewStateWithList(reviewStateFromMf, liveJudgeMeReviews),
    [reviewStateFromMf, liveJudgeMeReviews],
  );

  const REVIEWS_PER_PAGE = 10;

  const filteredReviews = useMemo(() => {
    return reviewState.reviews
      .filter((r) => reviewFilter === "all" || r.rating === reviewFilter)
      .sort((a, b) => {
        if (reviewSort === "helpful") return b.helpful - a.helpful;
        const da = Date.parse(a.date);
        const db = Date.parse(b.date);
        if (Number.isFinite(da) && Number.isFinite(db)) return db - da;
        return String(b.date).localeCompare(String(a.date));
      });
  }, [reviewState.reviews, reviewFilter, reviewSort]);

  const reviewTotalPages = Math.max(1, Math.ceil(filteredReviews.length / REVIEWS_PER_PAGE));

  const pagedReviews = useMemo(() => {
    const start = (reviewPage - 1) * REVIEWS_PER_PAGE;
    return filteredReviews.slice(start, start + REVIEWS_PER_PAGE);
  }, [filteredReviews, reviewPage]);

  useEffect(() => {
    setReviewPage(1);
  }, [product?.id, reviewFilter, reviewSort]);

  useEffect(() => {
    if (reviewPage > reviewTotalPages) setReviewPage(reviewTotalPages);
  }, [reviewPage, reviewTotalPages]);
  const histogramTotal = useMemo(
    () => reviewState.histogram.reduce((a, h) => a + h.count, 0),
    [reviewState.histogram],
  );
  const histogramDenom = Math.max(1, histogramTotal);

  const summaryStarFill = useMemo(
    () =>
      reviewState.averageRating != null
        ? Math.min(5, Math.max(0, Math.round(reviewState.averageRating)))
        : 0,
    [reviewState.averageRating],
  );

  useJudgeMeLoader(product?.id);

  // -------------------------------------------------------------------------
  // Early returns (loading / not found) — declared *after* all hooks above
  // so the hook order stays consistent across renders.
  // -------------------------------------------------------------------------
  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex justify-center items-center min-h-[60vh]">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
        <MobileBottomNav />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex flex-col justify-center items-center min-h-[60vh] text-center px-4">
          <Package className="w-16 h-16 text-muted-foreground mb-4" />
          <h1 className="text-2xl font-bold mb-2">Product not found</h1>
          <Link to="/" className="text-primary hover:underline">
            ← Back to home
          </Link>
        </div>
        <MobileBottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <ProductStructuredData product={product} />
      <Navbar />

      <div className="py-3 sm:py-6 lg:py-8 pb-40 lg:pb-10 overflow-x-hidden">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 w-full min-w-0">
          {/* Breadcrumb */}
          <ScrollReveal>
            <nav className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-muted-foreground mb-4 sm:mb-6 min-w-0">
              <Link to="/" className="hover:text-primary transition-colors flex-shrink-0">
                Home
              </Link>
              <span className="flex-shrink-0">/</span>
              <span className="text-foreground font-medium truncate min-w-0">{product.title}</span>
            </nav>
          </ScrollReveal>

          <div className="grid lg:grid-cols-2 gap-6 sm:gap-8 lg:gap-14 min-w-0">
            {/* ===== IMAGE GALLERY ===== */}
            <ScrollReveal>
              <div className="lg:sticky lg:top-24 min-w-0">
                {/* Desktop: vertical thumbnails + single main image */}
                <div className="hidden lg:flex gap-3 sm:gap-4 min-w-0">
                  {images.length > 1 && (
                    <div className="flex flex-col gap-2 max-h-[560px] overflow-y-auto scrollbar-hide pr-1">
                      {images.map((img: any, i: number) => (
                        <button
                          key={i}
                          onClick={() => setSelectedImage(i)}
                          aria-label={`View image ${i + 1}`}
                          className={`w-20 h-20 rounded-xl overflow-hidden flex-shrink-0 border-2 transition-all ${
                            i === selectedImage
                              ? "border-primary shadow-md ring-2 ring-primary/20"
                              : "border-border/50 opacity-60 hover:opacity-100 hover:border-primary/40"
                          }`}
                        >
                          <img
                            src={img.node.url}
                            alt=""
                            className="w-full h-full object-contain p-1"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="relative min-w-0 flex-1 group">
                    <button
                      type="button"
                      onClick={() => images[selectedImage] && setLightboxOpen(true)}
                      className="block w-full max-w-full aspect-square rounded-2xl overflow-hidden bg-gradient-cream shadow-lg border border-border/30 cursor-zoom-in"
                      aria-label="Zoom image"
                    >
                      <AnimatePresence mode="wait">
                        {images[selectedImage] ? (
                          <motion.img
                            key={selectedImage}
                            src={images[selectedImage].node.url}
                            alt={images[selectedImage].node.altText || product.title}
                            className="w-full h-full object-contain p-4 transition-transform duration-500 group-hover:scale-[1.04]"
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            transition={{ duration: 0.3 }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Package className="w-20 h-20 text-muted-foreground" />
                          </div>
                        )}
                      </AnimatePresence>
                    </button>

                    <div className="absolute top-2.5 left-2.5 sm:top-4 sm:left-4 flex flex-col gap-1 sm:gap-1.5 pointer-events-none">
                      <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-red-500 text-white text-[10px] sm:text-[11px] font-bold shadow-md">
                        <Zap className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                        {PROMO_OFF_PERCENT}% OFF
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-brand-yellow text-foreground text-[10px] sm:text-[11px] font-bold shadow-md">
                        <Award className="w-2.5 h-2.5 sm:w-3 sm:h-3" strokeWidth={2.4} />
                        Bestseller
                      </span>
                      <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 backdrop-blur text-foreground text-[11px] font-bold shadow-md border border-border/40">
                        <BadgeCheck className="w-3 h-3 text-primary" />
                        AYUSH Certified
                      </span>
                    </div>

                    <div className="absolute top-2.5 right-2.5 sm:top-4 sm:right-4 flex flex-col gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setWishlisted((v) => !v);
                          toast.success(wishlisted ? "Removed from wishlist" : "Added to wishlist");
                        }}
                        aria-label="Toggle wishlist"
                        className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white/95 backdrop-blur shadow-md border border-border/40 flex items-center justify-center hover:scale-110 active:scale-95 transition-transform"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 sm:w-[18px] sm:h-[18px] ${
                            wishlisted ? "fill-red-500 text-red-500" : "text-foreground/70"
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={handleShare}
                        aria-label="Share product"
                        className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white/95 backdrop-blur shadow-md border border-border/40 flex items-center justify-center hover:scale-110 active:scale-95 transition-transform"
                      >
                        <Share2 className="w-3.5 h-3.5 sm:w-[18px] sm:h-[18px] text-foreground/70" />
                      </button>
                      <button
                        type="button"
                        onClick={() => images[selectedImage] && setLightboxOpen(true)}
                        aria-label="Zoom image"
                        className="flex h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/95 backdrop-blur shadow-md border border-border/40 items-center justify-center hover:scale-110 transition-transform"
                      >
                        <ZoomIn className="w-[16px] h-[16px] sm:w-[18px] sm:h-[18px] text-foreground/70" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Mobile / tablet: swipe carousel + dots — avoids wide thumbnail strip */}
                <div className="lg:hidden w-full min-w-0 max-w-full">
                  <div className="relative w-full min-w-0">
                    <Carousel
                      setApi={setMobileGalleryApi}
                      opts={{ align: "start", loop: false }}
                      className="w-full min-w-0"
                    >
                      <CarouselContent className="-ml-0 ml-0">
                        {(images.length ? images : [null]).map((img: any, i: number) => (
                          <CarouselItem
                            key={img?.node?.id ?? img?.node?.url ?? `gallery-${i}`}
                            className="basis-full pl-0"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedImage(i);
                                setLightboxOpen(true);
                              }}
                              className="block w-full max-w-full aspect-square cursor-zoom-in touch-manipulation rounded-2xl border border-border/30 bg-gradient-cream shadow-lg overflow-hidden"
                              aria-label={`Zoom image ${i + 1}`}
                            >
                              {img ? (
                                <img
                                  src={img.node.url}
                                  alt={img.node.altText || product.title}
                                  draggable={false}
                                  className="pointer-events-none h-full w-full select-none object-contain p-4"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                  <Package className="h-20 w-20 text-muted-foreground" />
                                </div>
                              )}
                            </button>
                          </CarouselItem>
                        ))}
                      </CarouselContent>
                    </Carousel>

                    <div className="pointer-events-none absolute left-2.5 top-2.5 z-10 flex flex-col gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-md">
                        <Zap className="h-2.5 w-2.5" />
                        {PROMO_OFF_PERCENT}% OFF
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-yellow px-2 py-0.5 text-[10px] font-bold text-foreground shadow-md">
                        <Award className="h-2.5 w-2.5" strokeWidth={2.4} />
                        Bestseller
                      </span>
                    </div>

                    <div className="absolute right-2.5 top-2.5 z-10 flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setWishlisted((v) => !v);
                          toast.success(wishlisted ? "Removed from wishlist" : "Added to wishlist");
                        }}
                        aria-label="Toggle wishlist"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-border/40 bg-white/95 shadow-md backdrop-blur transition-transform hover:scale-110 active:scale-95"
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            wishlisted ? "fill-red-500 text-red-500" : "text-foreground/70"
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={handleShare}
                        aria-label="Share product"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-border/40 bg-white/95 shadow-md backdrop-blur transition-transform hover:scale-110 active:scale-95"
                      >
                        <Share2 className="h-3.5 w-3.5 text-foreground/70" />
                      </button>
                      <button
                        type="button"
                        onClick={() => images[selectedImage] && setLightboxOpen(true)}
                        aria-label="Zoom image"
                        className="flex h-9 w-9 items-center justify-center rounded-full border border-border/40 bg-white/95 shadow-md backdrop-blur transition-transform hover:scale-110"
                      >
                        <ZoomIn className="h-4 w-4 text-foreground/70" />
                      </button>
                    </div>
                  </div>

                  {images.length > 1 && (
                    <div
                      role="tablist"
                      aria-label="Product images"
                      className="mt-3 flex max-w-full flex-wrap justify-center gap-x-0.5 gap-y-2 px-1"
                    >
                      {images.map((_: any, i: number) => (
                        <button
                          key={i}
                          type="button"
                          role="tab"
                          aria-selected={i === selectedImage}
                          aria-label={`Go to image ${i + 1}`}
                          onClick={() => {
                            setSelectedImage(i);
                            mobileGalleryApi?.scrollTo(i);
                          }}
                          className={cn(
                            "flex min-h-10 min-w-10 touch-manipulation items-center justify-center rounded-full p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                          )}
                        >
                          <span
                            className={cn(
                              "block rounded-full transition-all duration-200",
                              i === selectedImage
                                ? "h-2 w-6 bg-primary"
                                : "h-2 w-2 bg-muted-foreground/40",
                            )}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </ScrollReveal>

            {/* ===== PRODUCT DETAILS ===== */}
            <ScrollReveal delay={0.1}>
              <div>
                {/* Tiny pill row: Verified, Bestseller, etc. */}
                <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 mb-2.5 sm:mb-3">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[9px] sm:text-[10px] font-bold uppercase tracking-wider">
                    <BadgeCheck className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                    Verified
                  </span>
                  {isLowStock && inStock && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider">
                      <Zap className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                      Only {lowStockCount} left
                    </span>
                  )}
                  {!inStock && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider">
                      Sold out
                    </span>
                  )}
                </div>

                {/* Title & Rating */}
                <h1 className="text-xl min-[400px]:text-[22px] sm:text-2xl lg:text-3xl font-bold text-foreground mb-2 font-display leading-snug break-words hyphens-auto">
                  {product.title}
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-1.5 mb-4">
                  {reviewState.averageRating != null ? (
                    <>
                      <div
                        className="flex items-center gap-0.5"
                        aria-label={`${reviewState.averageRating.toFixed(2)} out of 5 stars`}
                      >
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${
                              s <= summaryStarFill
                                ? "text-brand-yellow fill-brand-yellow"
                                : "text-brand-yellow/40 fill-brand-yellow/40"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-sm sm:text-base font-bold text-foreground tabular-nums">
                        {reviewState.averageRating.toFixed(2)}
                      </span>
                    </>
                  ) : reviewsLoading ? (
                    <span className="text-xs text-muted-foreground">Loading rating…</span>
                  ) : null}
                  <span className="text-muted-foreground/60 hidden sm:inline" aria-hidden>
                    ·
                  </span>
                  <a
                    href="#reviews"
                    className="text-xs sm:text-sm text-muted-foreground hover:text-primary underline-offset-4 hover:underline"
                  >
                    {reviewState.totalCount > 0
                      ? `${reviewState.totalCount} review${reviewState.totalCount === 1 ? "" : "s"}`
                      : reviewsLoading
                        ? "Loading reviews…"
                        : "No reviews yet"}
                  </a>
                </div>

                {/* Price block (with savings + tax line) */}
                <div className="rounded-2xl bg-gradient-to-br from-primary/5 via-brand-yellow/5 to-transparent border border-primary/10 p-3.5 sm:p-5 mb-4">
                  <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-1">
                    <p className="text-2xl min-[400px]:text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight tabular-nums">
                      ₹{price.toFixed(0)}
                    </p>
                    {comparePrice && comparePrice > price && (
                      <p className="text-sm sm:text-lg text-muted-foreground line-through">
                        ₹{comparePrice.toFixed(0)}
                      </p>
                    )}
                    <span className="text-[10px] sm:text-xs font-bold bg-red-500 text-white px-2 py-0.5 rounded-full">
                      {PROMO_OFF_PERCENT}% OFF
                    </span>
                  </div>
                  {savings > 0 && (
                    <p className="mt-1.5 text-xs sm:text-sm font-semibold text-green-700 dark:text-green-500">
                      You save ₹{savings.toFixed(0)} on this order
                    </p>
                  )}
                  {/* SKU + tax — compact two-line on mobile, single line on sm+ */}
                  <p className="text-[10.5px] sm:text-[11px] text-muted-foreground mt-1 leading-relaxed">
                    Tax included • Free shipping ₹249+
                    <span className="hidden sm:inline">
                      {" "}
                      • SKU: Atharva Health Solutions-{handle?.toUpperCase().slice(0, 8)}
                    </span>
                  </p>
                </div>

                {/* Variants */}
                {product.variants.edges.length > 1 && (
                  <div className="mb-5">
                    <h3 className="text-sm font-semibold text-foreground mb-2">
                      Pack:{" "}
                      <span className="text-muted-foreground font-normal">{variant?.title}</span>
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {product.variants.edges.map((v: any, i: number) => (
                        <Link
                          key={v.node.id}
                          to="/product/$handle"
                          params={{ handle }}
                          search={(prev) => ({
                            ...prev,
                            variant: shopifyVariantGidToNumericId(v.node.id),
                          })}
                          replace
                          className={`max-w-full break-words px-3 sm:px-5 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all border ${
                            i === selectedVariant
                              ? "bg-primary text-primary-foreground border-primary shadow-md"
                              : "bg-card border-border hover:border-primary/50 text-foreground"
                          }`}
                        >
                          {v.node.title}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quantity + Add to Cart */}
                <div
                  ref={ctaRef}
                  className="flex flex-col min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2 sm:gap-3 mb-3"
                >
                  <div className="inline-flex items-center justify-center border border-border rounded-xl flex-shrink-0 bg-card self-center min-[380px]:self-auto">
                    <button
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      aria-label="Decrease quantity"
                      className="h-12 min-h-[48px] w-11 sm:w-12 flex items-center justify-center hover:bg-muted transition-colors rounded-l-xl active:bg-muted"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-11 sm:w-12 text-center font-semibold text-foreground tabular-nums">
                      {quantity}
                    </span>
                    <button
                      onClick={() => setQuantity(quantity + 1)}
                      aria-label="Increase quantity"
                      className="h-12 min-h-[48px] w-11 sm:w-12 flex items-center justify-center hover:bg-muted transition-colors rounded-r-xl active:bg-muted"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    onClick={handleAddToCart}
                    disabled={isLoading || !variant?.availableForSale}
                    className="flex-1 min-w-0 inline-flex items-center justify-center gap-2 min-h-[48px] h-12 rounded-xl bg-primary text-primary-foreground font-bold text-[11px] sm:text-sm uppercase tracking-wider hover:bg-primary/90 transition-all disabled:opacity-50 px-2"
                  >
                    {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <>ADD TO CART</>}
                  </motion.button>
                </div>

                <div className="mb-4">
                  <BuyNowShiprocketBar
                    onClick={() => void handleBuyNow()}
                    disabled={!variant?.availableForSale}
                  />
                </div>

                {/* Trust highlights — 2×2 on mobile, 3×2 from sm+ so desktop cells stay wide enough (no overflow) */}
                <div className="mb-4 grid grid-cols-2 gap-2 sm:mb-5 sm:grid-cols-3 sm:gap-2.5 lg:gap-3">
                  {TRUST_HIGHLIGHTS.map((h) => (
                    <div
                      key={h.label}
                      className="group flex min-h-0 min-w-0 flex-row items-start gap-2 rounded-xl border border-border/60 bg-gradient-to-b from-card to-card/95 px-2.5 py-2 shadow-sm transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-md sm:px-3 sm:py-2.5"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary/12 to-brand-yellow/10 ring-1 ring-primary/10 sm:h-9 sm:w-9">
                        <h.icon
                          className="h-3.5 w-3.5 text-primary sm:h-4 sm:w-4"
                          strokeWidth={2.2}
                        />
                      </div>
                      <div className="min-w-0 flex-1 overflow-hidden text-left">
                        <span className="block text-[10px] font-bold leading-snug text-foreground sm:text-[11px] break-words [overflow-wrap:anywhere] hyphens-auto">
                          {h.label}
                        </span>
                        <span className="mt-0.5 block text-[8.5px] leading-snug text-muted-foreground sm:text-[9.5px] break-words [overflow-wrap:anywhere]">
                          {h.sub}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Payment Trust — single branded strip image with all
                    accepted methods (Secure Checkout · PhonePe · Visa ·
                    Mastercard · RuPay · COD). */}
                <div className="text-center mb-6">
                  <img
                    src="/securecheckoutwith.png"
                    alt="Secure checkout with PhonePe, Visa, Mastercard, RuPay and Cash on Delivery"
                    className="mx-auto w-full max-w-md h-auto"
                    loading="lazy"
                    width={1024}
                    height={120}
                  />
                  <p className="text-[10px] sm:text-[11px] text-muted-foreground text-center mt-3 max-w-lg mx-auto leading-relaxed">
                    {FDA_STRUCTURED_CLAIM_DISCLAIMER}{" "}
                    <Link
                      to="/medical-disclaimer"
                      className="text-primary font-medium hover:underline"
                    >
                      Medical disclaimer
                    </Link>
                  </p>
                </div>

              </div>
            </ScrollReveal>
          </div>
          {/* About this product — full width below gallery + purchase column */}
          {(product.descriptionHtml?.trim() || product.description?.trim()) && (
            <ScrollReveal className="mt-6 sm:mt-8 lg:mt-10">
              <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6 lg:p-8">
                <h2 className="text-base sm:text-lg font-bold text-foreground mb-3 sm:mb-4 font-display">
                  About this product
                </h2>
                {product.descriptionHtml?.trim() ? (
                  <div
                    className="product-description-html text-[13px] sm:text-sm lg:text-[15px] break-words [overflow-wrap:anywhere]"
                    dangerouslySetInnerHTML={{
                      __html: product.descriptionHtml.trim(),
                    }}
                  />
                ) : (
                  <p className="text-[13px] sm:text-sm lg:text-[15px] text-muted-foreground leading-relaxed break-words [overflow-wrap:anywhere]">
                    {product.description}
                  </p>
                )}
              </div>
            </ScrollReveal>
          )}


          {/* ===== FREQUENTLY BOUGHT TOGETHER =====
              Mobile: vertical row of compact "checkbox + thumb + name + price"
              line items — much easier to scan and tap than a horizontally
              scrolling product chain.
              Desktop (lg+): the classic horizontal chain with "+" between
              cards plus a side-pinned bundle total card. */}
          {fbtCompanions.length > 0 && (
            <ScrollReveal className="mt-8 sm:mt-12 lg:mt-14">
              <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6 lg:p-7">
                <div className="flex items-center gap-2 mb-1">
                  <Package className="w-4 h-4 text-brand-yellow" strokeWidth={2.2} aria-hidden />
                  <span className="text-eyebrow text-primary">— Bundle & save</span>
                </div>
                <h2 className="text-lg sm:text-xl lg:text-2xl font-bold text-foreground mb-4 sm:mb-5 font-display">
                  Frequently bought together
                </h2>

                {/* MOBILE / TABLET layout: vertical stack of items */}
                <div className="lg:hidden space-y-2.5">
                  {/* Anchor product (this item, locked-in) */}
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-primary/5 border border-primary/30">
                    <div className="w-14 h-14 rounded-lg bg-gradient-cream border border-primary/30 overflow-hidden p-1 flex-shrink-0">
                      {images[0] ? (
                        <img
                          src={images[0].node.url}
                          alt={product.title}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Package className="w-6 h-6 text-muted-foreground m-auto" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-primary mb-0.5">
                        This item
                      </span>
                      <p className="text-[12px] font-semibold text-foreground line-clamp-2 leading-tight">
                        {product.title}
                      </p>
                      <p className="text-[12px] text-primary font-bold mt-0.5 inline-flex items-center gap-1.5">
                        ₹{price.toFixed(0)}
                        <span className="text-[9px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full">
                          {PROMO_OFF_PERCENT}% OFF
                        </span>
                      </p>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-primary flex-shrink-0" />
                  </div>

                  {/* Companion products as toggleable list rows */}
                  {fbtCompanions.map((edge: any) => {
                    const p = edge.node;
                    const img = p.images?.edges?.[0]?.node?.url;
                    const pPrice = parseFloat(p.variants?.edges?.[0]?.node?.price?.amount ?? "0");
                    const checked = !!fbtSelection[p.id];
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-all ${
                          checked
                            ? "bg-primary/5 border-primary/40 shadow-sm"
                            : "bg-card border-border/60 hover:border-primary/30"
                        }`}
                      >
                        <div className="w-14 h-14 rounded-lg bg-gradient-cream border border-border/40 overflow-hidden p-1 flex-shrink-0">
                          {img ? (
                            <img src={img} alt={p.title} className="w-full h-full object-contain" />
                          ) : (
                            <Package className="w-6 h-6 text-muted-foreground m-auto" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="inline-block text-[9px] font-bold uppercase tracking-wider text-muted-foreground mb-0.5">
                            Add to bundle
                          </span>
                          <p className="text-[12px] font-semibold text-foreground line-clamp-2 leading-tight">
                            {p.title}
                          </p>
                          <p className="text-[12px] text-primary font-bold mt-0.5 inline-flex items-center gap-1.5">
                            ₹{pPrice.toFixed(0)}
                            <span className="text-[9px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full">
                              {PROMO_OFF_PERCENT}% OFF
                            </span>
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setFbtSelection((prev) => ({
                              ...prev,
                              [p.id]: e.target.checked,
                            }))
                          }
                          className="w-5 h-5 accent-primary cursor-pointer flex-shrink-0"
                        />
                      </label>
                    );
                  })}

                  {/* Bundle total card */}
                  <div className="rounded-xl bg-gradient-to-br from-primary/5 via-brand-yellow/5 to-transparent border border-primary/15 p-3.5 flex items-center justify-between gap-3 mt-3">
                    <div className="min-w-0">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                        Bundle total
                      </p>
                      <p className="text-xl font-extrabold text-foreground tabular-nums leading-none mt-0.5">
                        ₹{fbtBundleTotal.toFixed(0)}
                      </p>
                      <p className="text-[10.5px] text-green-700 font-semibold mt-0.5">
                        {Object.values(fbtSelection).filter(Boolean).length} extras selected
                      </p>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      onClick={handleAddBundle}
                      disabled={isLoading}
                      className="px-3 h-10 rounded-lg bg-primary text-primary-foreground font-bold text-[11px] uppercase tracking-wider hover:bg-primary/90 transition disabled:opacity-50 inline-flex items-center justify-center gap-1 flex-shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add bundle
                    </motion.button>
                  </div>
                </div>

                {/* DESKTOP layout: horizontal product chain + side bundle card */}
                <div className="hidden lg:flex lg:items-stretch gap-5">
                  {/* Product chain */}
                  <div className="flex items-center gap-3 flex-1">
                    <div className="flex-shrink-0 w-40">
                      <div className="aspect-square rounded-xl bg-gradient-cream border-2 border-primary/40 overflow-hidden p-2 relative">
                        {images[0] ? (
                          <img
                            src={images[0].node.url}
                            alt={product.title}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Package className="w-8 h-8 text-muted-foreground" />
                          </div>
                        )}
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-primary text-primary-foreground text-[9px] font-bold uppercase">
                          This item
                        </span>
                      </div>
                      <p className="mt-2 text-xs font-semibold text-foreground line-clamp-2">
                        {product.title}
                      </p>
                      <p className="text-xs text-primary font-bold inline-flex items-center gap-1.5">
                        ₹{price.toFixed(0)}
                        <span className="text-[9px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full">
                          {PROMO_OFF_PERCENT}% OFF
                        </span>
                      </p>
                    </div>

                    {fbtCompanions.map((edge: any) => {
                      const p = edge.node;
                      const img = p.images?.edges?.[0]?.node?.url;
                      const pPrice = parseFloat(p.variants?.edges?.[0]?.node?.price?.amount ?? "0");
                      const checked = !!fbtSelection[p.id];
                      return (
                        <div key={p.id} className="flex items-center flex-shrink-0 gap-3">
                          <Plus className="w-5 h-5 text-muted-foreground flex-shrink-0" />
                          <label className="cursor-pointer flex-shrink-0 w-40 group">
                            <div
                              className={`aspect-square rounded-xl bg-gradient-cream border-2 overflow-hidden p-2 relative transition-all ${
                                checked
                                  ? "border-primary shadow-md"
                                  : "border-border/50 hover:border-primary/40"
                              }`}
                            >
                              {img ? (
                                <img
                                  src={img}
                                  alt={p.title}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <Package className="w-8 h-8 text-muted-foreground" />
                                </div>
                              )}
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setFbtSelection((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.checked,
                                  }))
                                }
                                className="absolute top-1.5 right-1.5 w-4 h-4 accent-primary cursor-pointer"
                              />
                            </div>
                            <p className="mt-2 text-xs font-semibold text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                              {p.title}
                            </p>
                            <p className="text-xs text-primary font-bold inline-flex items-center gap-1.5">
                              ₹{pPrice.toFixed(0)}
                              <span className="text-[9px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full">
                                {PROMO_OFF_PERCENT}% OFF
                              </span>
                            </p>
                          </label>
                        </div>
                      );
                    })}
                  </div>

                  {/* Bundle total */}
                  <div className="w-72 flex-shrink-0 rounded-xl bg-gradient-to-br from-primary/5 via-brand-yellow/5 to-transparent border border-primary/15 p-4 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                        Bundle total
                      </p>
                      <p className="text-3xl font-extrabold text-foreground tabular-nums mt-1">
                        ₹{fbtBundleTotal.toFixed(0)}
                      </p>
                      <p className="text-xs text-green-700 font-semibold mt-0.5">
                        {Object.values(fbtSelection).filter(Boolean).length} extras selected
                      </p>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      onClick={handleAddBundle}
                      disabled={isLoading}
                      className="w-full h-11 rounded-lg bg-primary text-primary-foreground font-bold text-xs uppercase tracking-wider hover:bg-primary/90 transition disabled:opacity-50 inline-flex items-center justify-center gap-2"
                    >
                      <Plus className="w-4 h-4" />
                      Add bundle to cart
                    </motion.button>
                  </div>
                </div>
              </div>
            </ScrollReveal>
          )}

          {/* ===== CUSTOMER REVIEWS ===== */}
          <ScrollReveal className="mt-8 sm:mt-12">
              <div
                id="reviews"
                className="bg-card rounded-2xl border border-border/50 p-4 sm:p-6 lg:p-8 scroll-mt-24"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 mb-5 sm:mb-6">
                  <div className="min-w-0">
                    <span className="text-eyebrow text-primary">
                      — {judgemeCfg ? "Judge.me" : "Customer reviews"}
                    </span>
                    <h2 className="text-lg sm:text-xl lg:text-2xl font-bold text-foreground font-display">
                      Customer reviews
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleWriteReview}
                    className="inline-flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-full bg-foreground text-background text-[11px] sm:text-sm font-bold uppercase tracking-wider hover:opacity-90 transition flex-shrink-0"
                  >
                    <span className="hidden sm:inline">Write a review</span>
                    <span className="sm:hidden">Write</span>
                    <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                </div>

                <p className="text-[11px] sm:text-xs text-muted-foreground mb-5 leading-relaxed">
                  Reviews reflect individual experiences only and are not medical endorsements.{" "}
                  {FDA_STRUCTURED_CLAIM_DISCLAIMER}
                </p>

                {/* Rating summary — aggregate from Shopify; review text from custom.dardgo_reviews */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-8 mb-5 sm:mb-7 pb-5 sm:pb-7 border-b border-border/50">
                  <div className="flex sm:flex-col items-center sm:items-start gap-3 sm:gap-0 flex-shrink-0">
                    {judgemeCfg ? (
                      <div className="flex flex-col items-start gap-2">
                        <JudgeMePreviewBadge productId={product.id} />
                        {reviewState.averageRating != null && (
                          <p className="text-2xl sm:text-3xl font-extrabold text-foreground tabular-nums leading-none">
                            {reviewState.averageRating.toFixed(2)}
                          </p>
                        )}
                        <p className="text-[10px] sm:text-[11px] text-muted-foreground">
                          {reviewState.totalCount > 0
                            ? `Based on ${reviewState.totalCount} customer review${reviewState.totalCount === 1 ? "" : "s"}`
                            : "No reviews yet"}
                        </p>
                      </div>
                    ) : (
                      <>
                        <p className="text-4xl sm:text-6xl font-extrabold text-foreground tabular-nums leading-none">
                          {reviewState.averageRating != null
                            ? reviewState.averageRating.toFixed(2)
                            : "—"}
                        </p>
                        <div className="flex flex-col gap-0.5 sm:gap-0 items-start sm:items-start">
                          <div className="flex items-center gap-0.5 sm:mt-2">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                                  s <= summaryStarFill
                                    ? "text-brand-yellow fill-brand-yellow"
                                    : "text-brand-yellow/40 fill-brand-yellow/40"
                                }`}
                              />
                            ))}
                          </div>
                          <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-0.5 sm:mt-1">
                            {reviewState.totalCount > 0
                              ? `Based on ${reviewState.totalCount} customer review${reviewState.totalCount === 1 ? "" : "s"}`
                              : "No reviews yet"}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex-1 space-y-1 sm:space-y-1.5 w-full">
                    {histogramTotal > 0 ? (
                      reviewState.histogram.map((r) => (
                        <button
                          key={r.stars}
                          type="button"
                          onClick={() =>
                            setReviewFilter(reviewFilter === r.stars ? "all" : r.stars)
                          }
                          className={`flex items-center gap-2 w-full text-left rounded-lg px-1.5 py-1 transition-colors ${
                            reviewFilter === r.stars ? "bg-primary/10" : "hover:bg-muted/50"
                          }`}
                        >
                          <span className="text-[11px] sm:text-xs text-muted-foreground w-3">
                            {r.stars}
                          </span>
                          <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-brand-yellow fill-brand-yellow flex-shrink-0" />
                          <div className="flex-1 h-1.5 sm:h-2 bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full bg-brand-yellow rounded-full transition-all"
                              style={{ width: `${(r.count / histogramDenom) * 100}%` }}
                            />
                          </div>
                          <span className="text-[11px] sm:text-xs text-muted-foreground w-5 text-right">
                            {r.count}
                          </span>
                        </button>
                      ))
                    ) : (
                      <p className="text-[11px] sm:text-xs text-muted-foreground leading-relaxed">
                        {reviewState.totalCount > 0
                          ? judgemeCfg
                            ? "Star breakdown appears after you sync Judge.me reviews to custom.dardgo_reviews (npm run sync:judgeme-reviews)."
                            : "Star breakdown shows when individual reviews are synced via the custom.dardgo_reviews metafield. Overall score above comes from Shopify."
                          : "Connect reviews in Shopify or add a JSON list at custom.dardgo_reviews on the product."}
                      </p>
                    )}
                  </div>
                </div>

                {/* Filter + sort row — split into two flex rows on mobile so the
                  filter pills can scroll horizontally without crowding the
                  sort dropdown. Single row on tablet+. */}
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2 mb-4 sm:mb-5">
                  <div
                    className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 sm:mx-0 sm:px-0"
                    data-lenis-prevent
                  >
                    <span className="text-[10px] sm:text-[11px] uppercase tracking-wider font-bold text-muted-foreground mr-1 flex-shrink-0">
                      Filter:
                    </span>
                    {(["all", 5, 4, 3] as Array<number | "all">).map((f) => (
                      <button
                        key={String(f)}
                        type="button"
                        onClick={() => setReviewFilter(f)}
                        className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[10px] sm:text-[11px] font-semibold transition flex-shrink-0 ${
                          reviewFilter === f
                            ? "bg-foreground text-background"
                            : "bg-muted/60 text-muted-foreground hover:bg-primary/10 hover:text-primary"
                        }`}
                      >
                        {f === "all" ? "All" : `${f}★`}
                      </button>
                    ))}
                  </div>
                  <span className="sm:ml-auto text-[10px] sm:text-[11px] text-muted-foreground flex items-center gap-1.5 sm:gap-2">
                    Sort by
                    <select
                      value={reviewSort}
                      onChange={(e) => setReviewSort(e.target.value as "recent" | "helpful")}
                      className="px-2 py-1 rounded-md border border-border/50 bg-background text-[10px] sm:text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
                    >
                      <option value="recent">Most recent</option>
                      <option value="helpful">Most helpful</option>
                    </select>
                  </span>
                </div>

                {/* Individual reviews — Judge.me API or custom.dardgo_reviews metafield */}
                <div className="space-y-3 sm:space-y-5">
                  {(() => {
                    if (reviewsLoading) {
                      return (
                        <div className="flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground">
                          <Loader2 className="w-8 h-8 animate-spin text-primary" />
                          <p className="text-sm">Loading reviews…</p>
                        </div>
                      );
                    }

                    const list = pagedReviews;
                    if (list.length > 0) {
                      return list.map((review, i) => (
                        <motion.div
                          key={`${review.name}-${review.date}-${i}`}
                          initial={{ opacity: 0, y: 10 }}
                          whileInView={{ opacity: 1, y: 0 }}
                          viewport={{ once: true }}
                          transition={{ delay: i * 0.05 }}
                          className="p-3 sm:p-4 rounded-xl bg-muted/30 border border-border/30"
                        >
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                                <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-primary" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="text-[13px] sm:text-sm font-semibold text-foreground truncate">
                                    {review.name}
                                  </p>
                                  {review.verified && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 text-[8.5px] sm:text-[9px] font-bold uppercase">
                                      <BadgeCheck className="w-2.5 h-2.5" />
                                      Verified
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-muted-foreground">{review.date}</p>
                              </div>
                            </div>
                            <div className="flex gap-0.5 flex-shrink-0">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <Star
                                  key={s}
                                  className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${
                                    s <= review.rating
                                      ? "text-brand-yellow fill-brand-yellow"
                                      : "text-border"
                                  }`}
                                />
                              ))}
                            </div>
                          </div>
                          <p className="text-[13px] sm:text-sm font-semibold text-foreground mb-1">
                            {review.title}
                          </p>
                          <p className="text-[12.5px] sm:text-sm text-muted-foreground leading-relaxed mb-2.5 sm:mb-3">
                            {review.text}
                          </p>
                          <div className="flex items-center gap-2 sm:gap-3 text-[11px] text-muted-foreground">
                            <button
                              type="button"
                              onClick={() => toast.success("Thanks for your feedback!")}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-primary/10 hover:text-primary transition"
                            >
                              <ThumbsUp className="w-3 h-3" />
                              Helpful · {review.helpful}
                            </button>
                          </div>
                        </motion.div>
                      ));
                    }
                    if (reviewState.reviews.length > 0 && filteredReviews.length === 0) {
                      return (
                        <p className="text-center text-xs sm:text-sm text-muted-foreground py-8">
                          No reviews match this filter yet.
                        </p>
                      );
                    }
                    if (reviewState.totalCount > 0) {
                      return (
                        <p className="text-center text-xs sm:text-sm text-muted-foreground py-8 leading-relaxed px-2">
                          {reviewState.totalCount} rating
                          {reviewState.totalCount === 1 ? "" : "s"} on file, but review text could
                          not be loaded. Check{" "}
                          <code className="rounded bg-muted px-1 py-0.5 text-[10px]">
                            JUDGEME_API_TOKEN
                          </code>{" "}
                          in <code className="rounded bg-muted px-1 py-0.5 text-[10px]">.env.local</code>{" "}
                          and restart the dev server.
                        </p>
                      );
                    }
                    return (
                      <p className="text-center text-xs sm:text-sm text-muted-foreground py-8">
                        No reviews yet. Customers can leave a review using the button above.
                      </p>
                    );
                  })()}
                </div>

                {!reviewsLoading && filteredReviews.length > REVIEWS_PER_PAGE ? (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-border/40">
                    <p className="text-[11px] sm:text-xs text-muted-foreground">
                      Showing {(reviewPage - 1) * REVIEWS_PER_PAGE + 1}–
                      {Math.min(reviewPage * REVIEWS_PER_PAGE, filteredReviews.length)} of{" "}
                      {filteredReviews.length} review{filteredReviews.length === 1 ? "" : "s"}
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full h-8 px-3 text-xs"
                        disabled={reviewPage <= 1}
                        onClick={() => setReviewPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <span className="text-xs font-medium tabular-nums px-1">
                        {reviewPage} / {reviewTotalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full h-8 px-3 text-xs"
                        disabled={reviewPage >= reviewTotalPages}
                        onClick={() => setReviewPage((p) => Math.min(reviewTotalPages, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}

              </div>
            </ScrollReveal>

          {judgemeCfg && product && (
            <JudgeMeWriteReviewDialog
              open={writeReviewOpen}
              onOpenChange={setWriteReviewOpen}
              productId={product.id}
              productTitle={product.title}
              onSubmitted={refetchLiveReviews}
            />
          )}

          {/* ===== RECOMMENDED PRODUCTS ===== */}
          {recommendedProducts.length > 0 && (
            <ScrollReveal className="mt-8 sm:mt-12">
              <div className="flex items-end justify-between gap-3 mb-4 sm:mb-6">
                <div className="min-w-0">
                  <span className="text-eyebrow text-primary">— You may also like</span>
                  <h2 className="text-lg sm:text-xl lg:text-2xl font-bold text-foreground font-display">
                    Recommended for you
                  </h2>
                </div>
                <Link
                  to="/collections/$handle"
                  params={{ handle: "all" }}
                  className="hidden sm:inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline underline-offset-4 flex-shrink-0"
                >
                  View all
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 items-stretch">
                {recommendedProducts.map((edge: any) => {
                  const p = edge.node;
                  const img = p.images?.edges?.[0]?.node?.url;
                  const variantNode = p.variants?.edges?.[0]?.node;
                  const pPrice = parseFloat(variantNode?.price?.amount ?? "0");
                  const pCompare = variantNode?.compareAtPrice
                    ? parseFloat(variantNode.compareAtPrice.amount)
                    : null;
                  const pSoldOut = variantNode ? !variantNode.availableForSale : false;
                  return (
                    <Link
                      key={p.id}
                      to="/product/$handle"
                      params={{ handle: p.handle }}
                      className="group flex h-full min-h-0 flex-col overflow-hidden rounded-xl border-2 border-border/90 bg-card shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-card-hover sm:rounded-2xl"
                    >
                      <div className="relative aspect-square shrink-0 overflow-hidden bg-gradient-cream">
                        {img ? (
                          <img
                            src={img}
                            alt={p.title}
                            className="w-full h-full object-contain p-2 sm:p-3 group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Package className="w-8 h-8 sm:w-10 sm:h-10 text-muted-foreground" />
                          </div>
                        )}
                        <span className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-full bg-red-500 text-white text-[9px] sm:text-[10px] font-bold shadow">
                          {PROMO_OFF_PERCENT}% OFF
                        </span>
                        {pSoldOut && (
                          <div className="absolute inset-0 flex items-center justify-center bg-foreground/40">
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold">
                              Sold out
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex min-h-0 flex-1 flex-col p-2.5 sm:p-3.5">
                        <p className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                          Atharva Health Solutions
                        </p>
                        <h3
                          title={p.title}
                          className="mb-1 line-clamp-3 text-[12px] font-semibold leading-snug text-foreground break-words hyphens-auto sm:mb-1.5 sm:text-sm group-hover:text-primary transition-colors"
                        >
                          {p.title}
                        </h3>
                        <div className="mt-auto flex items-end justify-between gap-2 border-t border-border/40 pt-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-[13px] sm:text-base font-bold text-foreground">
                                ₹{pPrice.toFixed(0)}
                              </p>
                              <span className="text-[9px] sm:text-[10px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full">
                                {PROMO_OFF_PERCENT}% OFF
                              </span>
                            </div>
                            {pCompare && pCompare > pPrice && (
                              <p className="text-[10px] sm:text-[11px] text-muted-foreground line-through">
                                ₹{pCompare.toFixed(0)}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => handleRecommendedAddToCart(p, e)}
                            disabled={isLoading || pSoldOut}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2 py-1.5 text-[10px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50 sm:gap-1.5 sm:px-3 sm:py-2 sm:text-[11px]"
                          >
                            {isLoading ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ShoppingCart className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                            )}
                            <span className="hidden sm:inline">Add to cart</span>
                            <span className="sm:hidden">Add</span>
                          </button>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </ScrollReveal>
          )}
        </div>
      </div>

      {/* Sticky mobile CTA — thumb + price + qty (same as desktop strip) + Add to cart */}
      <div className="fixed bottom-16 lg:hidden left-0 right-0 z-40 glass border-t border-border/50 px-2.5 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="w-11 h-11 rounded-lg bg-gradient-cream flex-shrink-0 overflow-hidden border border-border/40">
            {images[selectedImage] ? (
              <img
                src={images[selectedImage].node.url}
                alt={product.title}
                className="w-full h-full object-contain p-1"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Package className="w-5 h-5 text-muted-foreground" />
              </div>
            )}
          </div>
          <div className="flex-shrink-0 min-w-0">
            <p className="text-[15px] font-bold text-foreground leading-none tabular-nums">
              ₹{price.toFixed(0)}
            </p>
            <p className="text-[9.5px] text-red-500 font-bold mt-0.5">{PROMO_OFF_PERCENT}% OFF</p>
          </div>
          <div className="inline-flex shrink-0 items-center rounded-xl border border-border bg-card overflow-hidden">
            <button
              type="button"
              onClick={() => setQuantity(Math.max(1, quantity - 1))}
              aria-label="Decrease quantity"
              className="h-11 w-8 flex items-center justify-center hover:bg-muted active:bg-muted/80 transition-colors rounded-l-xl"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-7 text-center text-sm font-semibold text-foreground tabular-nums sm:w-8">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity(quantity + 1)}
              aria-label="Increase quantity"
              className="h-11 w-8 flex items-center justify-center hover:bg-muted active:bg-muted/80 transition-colors rounded-r-xl"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={handleAddToCart}
            disabled={isLoading || !inStock}
            className="flex-1 min-w-0 h-11 rounded-xl bg-primary text-primary-foreground font-bold text-[11px] disabled:opacity-50 uppercase tracking-wider inline-flex items-center justify-center gap-1"
          >
            {isLoading ? "Adding…" : inStock ? "Add to Cart" : "Sold out"}
          </motion.button>
        </div>
      </div>

      {/* Sticky desktop CTA — only appears once the in-page ATC scrolls out. */}
      <AnimatePresence>
        {showStickyCta && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="hidden lg:block fixed bottom-0 left-0 right-0 z-40 bg-background/90 backdrop-blur-md border-t border-border/50 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.15)]"
          >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3 flex items-center gap-4">
              <div className="w-12 h-12 rounded-lg bg-gradient-cream flex-shrink-0 overflow-hidden border border-border/40">
                {images[selectedImage] ? (
                  <img
                    src={images[selectedImage].node.url}
                    alt={product.title}
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Package className="w-5 h-5 text-muted-foreground" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{product.title}</p>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-foreground tabular-nums">
                    ₹{price.toFixed(0)}
                  </span>
                  {comparePrice && comparePrice > price && (
                    <span className="text-xs text-muted-foreground line-through">
                      ₹{comparePrice.toFixed(0)}
                    </span>
                  )}
                  <span className="text-[10px] font-bold bg-red-500 text-white px-1.5 py-0.5 rounded-full">
                    {PROMO_OFF_PERCENT}% OFF
                  </span>
                </div>
              </div>
              <div className="inline-flex items-center border border-border rounded-xl bg-card flex-shrink-0">
                <button
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  aria-label="Decrease quantity"
                  className="h-10 w-9 flex items-center justify-center hover:bg-muted transition-colors rounded-l-xl"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-8 text-center font-semibold text-foreground text-sm tabular-nums">
                  {quantity}
                </span>
                <button
                  onClick={() => setQuantity(quantity + 1)}
                  aria-label="Increase quantity"
                  className="h-10 w-9 flex items-center justify-center hover:bg-muted transition-colors rounded-r-xl"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={handleAddToCart}
                disabled={isLoading || !inStock}
                className="h-10 px-6 rounded-xl bg-primary text-primary-foreground font-bold text-xs uppercase tracking-wider hover:bg-primary/90 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Add to cart</>}
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image lightbox modal */}
      <AnimatePresence>
        {lightboxOpen && images[selectedImage] && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            data-lenis-prevent
            className="fixed inset-0 z-[80] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setLightboxOpen(false)}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur text-white flex items-center justify-center transition"
            >
              <X className="w-5 h-5" />
            </button>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedImage((selectedImage - 1 + images.length) % images.length);
                  }}
                  aria-label="Previous image"
                  className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur text-white flex items-center justify-center transition"
                >
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedImage((selectedImage + 1) % images.length);
                  }}
                  aria-label="Next image"
                  className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur text-white flex items-center justify-center transition"
                >
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              </>
            )}
            <motion.img
              key={selectedImage}
              src={images[selectedImage].node.url}
              alt={images[selectedImage].node.altText || product.title}
              onClick={(e) => e.stopPropagation()}
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="max-w-[92vw] max-h-[88vh] object-contain rounded-xl"
            />
            {images.length > 1 && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 backdrop-blur text-white text-xs font-semibold">
                {selectedImage + 1} / {images.length}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <Footer />
      <WhatsAppFloat
        className={cn(
          "bottom-[calc(8.75rem+env(safe-area-inset-bottom))]",
          showStickyCta
            ? "lg:bottom-[calc(5.5rem+env(safe-area-inset-bottom))]"
            : "lg:bottom-6",
        )}
      />
      <MobileBottomNav />
    </div>
  );
}
