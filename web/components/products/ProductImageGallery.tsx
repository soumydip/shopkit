"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";

interface ProductImageGalleryProps {
  images: string[];
  productName: string;
  discountPercent?: number;
}

export function ProductImageGallery({
  images,
  productName,
  discountPercent = 0,
}: ProductImageGalleryProps) {
  const [api, setApi] = useState<CarouselApi>();
  const [selectedIndex, setSelectedIndex] = useState(0);

  const safeImages =
    images && images.length > 0
      ? images
      : ["https://placehold.co/800x800/f4f4f5/71717a?text=Shopkit"];

  useEffect(() => {
    if (!api) return;

    const onSelect = () => {
      setSelectedIndex(api.selectedScrollSnap());
    };

    onSelect();
    api.on("select", onSelect);
    api.on("reInit", onSelect);

    return () => {
      api.off("select", onSelect);
      api.off("reInit", onSelect);
    };
  }, [api]);

  const handleThumbClick = (index: number) => {
    setSelectedIndex(index);
    api?.scrollTo(index);
  };

  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row">
      {/* Left Vertical Thumbnails (Desktop) / Bottom Row (Mobile) */}
      {safeImages.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 sm:max-h-[480px] sm:w-20 sm:flex-col sm:overflow-y-auto sm:pb-0">
          {safeImages.map((img, index) => (
            <button
              key={`${img}-${index}`}
              type="button"
              onClick={() => handleThumbClick(index)}
              onMouseEnter={() => handleThumbClick(index)}
              aria-label={`View image ${index + 1}`}
              className={cn(
                "relative h-16 w-16 shrink-0 overflow-hidden rounded-md border-2 bg-muted transition-all sm:h-20 sm:w-20",
                selectedIndex === index
                  ? "border-primary ring-2 ring-primary/20"
                  : "border-transparent opacity-70 hover:opacity-100",
              )}
            >
              <img
                src={img}
                alt={`${productName} thumbnail ${index + 1}`}
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {/* Main Carousel */}
      <div className="relative flex-1 overflow-hidden rounded-xl border bg-muted/30">
        {discountPercent > 0 && (
          <span className="absolute left-3 top-3 z-10 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm">
            {discountPercent}% OFF
          </span>
        )}

        <Carousel
          setApi={setApi}
          opts={{ loop: safeImages.length > 1 }}
          className="w-full"
        >
          <CarouselContent>
            {safeImages.map((img, index) => (
              <CarouselItem key={`${img}-main-${index}`}>
                <div className="flex aspect-square items-center justify-center bg-background p-4 sm:p-6">
                  <img
                    src={img}
                    alt={`${productName} - ${index + 1}`}
                    className="max-h-[440px] w-full object-contain transition-transform duration-300 hover:scale-105"
                  />
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>

          {safeImages.length > 1 && (
            <>
              <CarouselPrevious className="left-3 h-9 w-9 bg-background/90 shadow-sm" />
              <CarouselNext className="right-3 h-9 w-9 bg-background/90 shadow-sm" />
            </>
          )}
        </Carousel>

        {/* Mobile Dot Indicators */}
        {safeImages.length > 1 && (
          <div className="flex justify-center gap-1.5 py-3 sm:hidden">
            {safeImages.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleThumbClick(idx)}
                aria-label={`Slide ${idx + 1}`}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  selectedIndex === idx
                    ? "w-5 bg-primary"
                    : "w-1.5 bg-muted-foreground/30",
                )}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
